import { afterEach, expect, it, vi } from 'vitest';
import type { Response } from 'express';
import type { AuthRequest } from '../src/middlewares/auth';
import type { IUser } from '../src/models/User';
import type { IConversation } from '../src/models/Conversation';
import * as chat from '../src/controllers/chatController';
import {
  assertConversationAccess,
  getUserTotalUnreadCount,
  isTrustedCloudinaryUrl,
  listConversationMessages,
} from '../src/services/chatService';

const db = vi.hoisted(() => ({
  conversation: vi.fn(),
  message: vi.fn(),
  conversations: vi.fn(),
}));
vi.mock('../src/models/Conversation', () => ({
  Conversation: { findById: db.conversation, find: db.conversations },
}));
vi.mock('../src/models/DirectMessage', () => ({
  DirectMessage: { findOne: db.message },
}));
vi.mock('../src/models/User', () => ({ User: {} }));
vi.mock('../src/models/Course', () => ({ Course: {} }));
vi.mock('../src/models/UserInteraction', () => ({ UserInteraction: {} }));
vi.mock('../src/models/Order', () => ({ default: {} }));
vi.mock('../src/socket/chatSocket', () => ({}));
vi.mock('../src/config/cloudinary', () => ({ default: {} }));

const user = {
  _id: '123456789012345678901234',
  role: 'STUDENT',
} as unknown as IUser;
const fileName = 'beefbeef-1234-4321-8888-123456789abc-report.pdf';
const attachment = {
  url: '/api/v1/chat/files/' + fileName,
  mimeType: 'application/pdf',
};
function response() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
    setHeader: vi.fn(),
    sendFile: vi.fn(),
  } as unknown as Response;
}
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

it.each([
  chat.getSocketToken,
  chat.getUnreadCount,
  chat.getContacts,
  chat.getConversations,
  chat.createOrOpenConversation,
  chat.getMessages,
  chat.postMessage,
  chat.markAsRead,
  chat.uploadChatAttachment,
  chat.getChatAttachment,
  chat.serveLocalChatFile,
])('requires authentication for %s', async (handler) => {
  const res = response();
  await handler({} as AuthRequest, res);
  expect(res.status).toHaveBeenCalledWith(401);
});
it.each([undefined, { originalname: 'picture.jpg', mimetype: 'text/plain' }])(
  'rejects missing or mismatched uploads',
  async (file) => {
    const res = response();
    await chat.uploadChatAttachment({ user, file } as AuthRequest, res);
    expect(res.status).toHaveBeenCalledWith(400);
  },
);
it('rejects invalid file names before database access', async () => {
  const res = response();
  await chat.serveLocalChatFile(
    { user, params: { fileName: 'invalid' } } as unknown as AuthRequest,
    res,
  );
  expect(res.status).toHaveBeenCalledWith(404);
  expect(db.message).not.toHaveBeenCalled();
});
it.each([true, false])('enforces file membership %s', async (member) => {
  const res = response();
  db.message.mockResolvedValueOnce({
    conversationId: 'chat',
    attachments: [attachment],
  });
  db.conversation.mockResolvedValueOnce({
    participants: member ? [user._id] : [],
  });
  await chat.serveLocalChatFile(
    { user, params: { fileName } } as unknown as AuthRequest,
    res,
  );
  if (member) {
    expect(res.sendFile).toHaveBeenCalledWith(
      fileName,
      expect.objectContaining({ root: expect.any(String) }),
      expect.any(Function),
    );
  } else {
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.sendFile).not.toHaveBeenCalled();
  }
});
it('limits support access to the requester and active admins', () => {
  const ticket = {
    conversationType: 'SUPPORT',
    supportRequesterId: user._id,
  } as IConversation;
  const admin = { _id: 'other', role: 'ADMIN' } as unknown as IUser;
  expect(() => assertConversationAccess(ticket, user)).not.toThrow();
  expect(() => assertConversationAccess(ticket, admin)).not.toThrow();
  expect(() =>
    assertConversationAccess(ticket, { ...admin, status: 'BLOCKED' } as IUser),
  ).toThrow();
  expect(() =>
    assertConversationAccess(ticket, { ...user, _id: admin._id } as IUser),
  ).toThrow();
});
it.each(['ADMIN', 'STUDENT'])(
  'sums direct and support unread messages for %s',
  async (role) => {
    db.conversations.mockReturnValueOnce({
      select: () => [
        { conversationType: 'SUPPORT', unreadByAdmin: 3, unreadByRequester: 1 },
        { unreadCounts: new Map([[String(user._id), 2]]) },
        { unreadCounts: { [String(user._id)]: 4 } },
        {},
      ],
    });
    expect(await getUserTotalUnreadCount({ ...user, role } as IUser)).toBe(
      role === 'ADMIN' ? 9 : 7,
    );
  },
);
it('distinguishes malformed and missing conversation IDs', async () => {
  await expect(
    listConversationMessages({ conversationId: 'bad', user }),
  ).rejects.toMatchObject({ statusCode: 400 });
  db.conversation.mockResolvedValueOnce(null);
  await expect(
    listConversationMessages({ conversationId: String(user._id), user }),
  ).rejects.toMatchObject({ statusCode: 404 });
});
it('requires the configured cloud and HTTPS', () => {
  vi.stubEnv('CLOUDINARY_NAME', 'demo');
  expect(isTrustedCloudinaryUrl('https://res.cloudinary.com/demo/a')).toBe(
    true,
  );
  expect(isTrustedCloudinaryUrl('https://res.cloudinary.com/other/a')).toBe(
    false,
  );
  expect(isTrustedCloudinaryUrl('http://res.cloudinary.com/demo/a')).toBe(
    false,
  );
  expect(isTrustedCloudinaryUrl('invalid')).toBe(false);
});
