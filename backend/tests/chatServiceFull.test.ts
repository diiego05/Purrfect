import mongoose from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockConversation,
  mockDirectMessage,
  mockCourse,
  mockUser,
  mockOrder,
  mockUserInteraction,
  mockHasEnrollment,
} = vi.hoisted(() => ({
  mockConversation: {
    findOne: vi.fn(),
    create: vi.fn(),
    find: vi.fn(),
    findById: vi.fn(),
    findByIdAndUpdate: vi.fn(),
  },
  mockDirectMessage: {
    find: vi.fn(),
    create: vi.fn(),
    updateMany: vi.fn(),
    findById: vi.fn(),
    findOne: vi.fn(),
  },
  mockCourse: {
    find: vi.fn(),
    findOne: vi.fn(),
    findById: vi.fn(),
    exists: vi.fn(),
  },
  mockUser: {
    find: vi.fn(),
    findById: vi.fn(),
  },
  mockOrder: {
    find: vi.fn(),
    findOne: vi.fn(),
  },
  mockUserInteraction: {
    find: vi.fn(),
    findOne: vi.fn(),
  },
  mockHasEnrollment: vi.fn(),
}));

vi.mock('../src/models/Conversation', () => ({
  Conversation: mockConversation,
}));
vi.mock('../src/models/DirectMessage', () => ({
  DirectMessage: mockDirectMessage,
}));
vi.mock('../src/models/Course', () => ({ Course: mockCourse }));
vi.mock('../src/models/User', () => ({ User: mockUser }));
vi.mock('../src/models/Order', () => ({
  Order: mockOrder,
  default: mockOrder,
}));
vi.mock('../src/models/UserInteraction', () => ({
  UserInteraction: mockUserInteraction,
}));
vi.mock('../src/utils/courseProgress', () => ({
  hasValidCourseEnrollment: (...a: unknown[]) => mockHasEnrollment(...a),
}));

import * as chatSvc from '../src/services/chatService';

const chain = <T>(val: T) => {
  const c = {
    select: vi.fn(() => c),
    populate: vi.fn(() => c),
    sort: vi.fn(() => c),
    limit: vi.fn(() => c),
    lean: vi.fn(async () => val),
    then: (res: (v: T) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve(val).then(res, rej),
  };
  return c;
};

beforeEach(() => {
  vi.clearAllMocks();
  mockOrder.findOne.mockImplementation((q: { status?: unknown }) =>
    chain(q?.status === 'PAID' ? { _id: 'o1' } : null),
  );
  mockUserInteraction.findOne.mockImplementation(() => chain(null));
});

describe('services/chatService full coverage', () => {
  const stuId = new mongoose.Types.ObjectId();
  const instId = new mongoose.Types.ObjectId();
  const admId = new mongoose.Types.ObjectId();
  const convId = new mongoose.Types.ObjectId();
  const courseId = new mongoose.Types.ObjectId();
  const msgId = new mongoose.Types.ObjectId();

  const student = {
    _id: stuId,
    role: 'STUDENT',
    status: 'ACTIVE',
    fullName: 'Stu',
    email: 's@t.com',
  } as never;
  const instructor = {
    _id: instId,
    role: 'INSTRUCTOR',
    status: 'ACTIVE',
    fullName: 'Inst',
    email: 'i@t.com',
  } as never;
  const admin = {
    _id: admId,
    role: 'ADMIN',
    status: 'ACTIVE',
    fullName: 'Adm',
    email: 'a@t.com',
  } as never;

  const makeConv = (overrides: Record<string, unknown> = {}) => ({
    _id: convId,
    conversationType: 'DIRECT',
    participantKey: `direct:${stuId}:${instId}`,
    participants: [stuId, instId],
    unreadCounts: new Map([[stuId.toString(), 2]]),
    lastMessageText: 'hi',
    lastMessageAt: new Date(),
    updatedAt: new Date(),
    populate: vi.fn().mockResolvedValue(undefined),
    save: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });

  it('covers resolveOrCreateConversation matrix and duplicate-key retry', async () => {
    await expect(
      chatSvc.resolveOrCreateConversation({
        currentUser: { ...student, status: 'BLOCKED' } as never,
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      chatSvc.resolveOrCreateConversation({
        currentUser: admin,
        targetType: 'SUPPORT',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    // Student opens SUPPORT channel
    mockCourse.findOne.mockReturnValueOnce(
      chain({ _id: courseId, instructorId: instId, status: 'PUBLISHED' }),
    );
    mockConversation.findOne.mockResolvedValueOnce(null);
    const supportConv = makeConv({
      conversationType: 'SUPPORT',
      supportRequesterId: stuId,
      participants: [stuId],
    });
    mockConversation.create.mockResolvedValueOnce(supportConv);
    expect(
      (
        await chatSvc.resolveOrCreateConversation({
          currentUser: student,
          targetType: 'SUPPORT',
          courseId: courseId.toString(),
        })
      ).conversationType,
    ).toBe('SUPPORT');

    // Admin <-> Student -> SUPPORT
    mockUser.findById.mockResolvedValueOnce(student);
    mockConversation.findOne.mockResolvedValueOnce(supportConv);
    await chatSvc.resolveOrCreateConversation({
      currentUser: admin,
      targetUserId: stuId.toString(),
    });

    // Student <-> Student blocked
    mockUser.findById.mockResolvedValueOnce({
      _id: new mongoose.Types.ObjectId(),
      role: 'STUDENT',
    });
    await expect(
      chatSvc.resolveOrCreateConversation({
        currentUser: student,
        targetUserId: new mongoose.Types.ObjectId().toString(),
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Instructor <-> Instructor blocked
    mockUser.findById.mockResolvedValueOnce({
      _id: new mongoose.Types.ObjectId(),
      role: 'INSTRUCTOR',
    });
    await expect(
      chatSvc.resolveOrCreateConversation({
        currentUser: instructor,
        targetUserId: new mongoose.Types.ObjectId().toString(),
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Student -> Instructor with published course creates DIRECT
    mockUser.findById.mockResolvedValueOnce(instructor);
    mockConversation.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    mockCourse.findOne.mockReturnValueOnce(
      chain({ _id: courseId, instructorId: instId, status: 'PUBLISHED' }),
    );
    mockCourse.findById.mockReturnValueOnce(chain({ status: 'PUBLISHED' }));
    mockConversation.create.mockRejectedValueOnce({ code: 11000 });
    mockConversation.findOne.mockResolvedValueOnce(makeConv());
    const direct = await chatSvc.resolveOrCreateConversation({
      currentUser: student,
      targetUserId: instId.toString(),
      courseId: courseId.toString(),
    });
    expect(direct.conversationType).toBe('DIRECT');

    // Instructor -> Student enrolled
    mockUser.findById.mockResolvedValueOnce(student);
    mockConversation.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    mockCourse.find.mockReturnValueOnce(chain([{ _id: courseId }]));
    mockHasEnrollment.mockResolvedValueOnce(true);
    mockConversation.create.mockResolvedValueOnce(makeConv());
    await chatSvc.resolveOrCreateConversation({
      currentUser: instructor,
      targetUserId: stuId.toString(),
    });

    // Admin <-> Admin DIRECT
    const adm2Id = new mongoose.Types.ObjectId();
    mockUser.findById.mockResolvedValueOnce({ _id: adm2Id, role: 'ADMIN' });
    mockConversation.findOne.mockResolvedValueOnce(null);
    mockConversation.create.mockResolvedValueOnce(
      makeConv({ participants: [admId, adm2Id] }),
    );
    await chatSvc.resolveOrCreateConversation({
      currentUser: admin,
      targetUserId: adm2Id.toString(),
    });

    // Student -> Admin SUPPORT
    mockUser.findById.mockResolvedValueOnce(admin);
    mockConversation.findOne.mockResolvedValueOnce(supportConv);
    await chatSvc.resolveOrCreateConversation({
      currentUser: student,
      targetUserId: admId.toString(),
    });

    // Self-chat, invalid target ID, missing target
    await expect(
      chatSvc.resolveOrCreateConversation({
        currentUser: student,
        targetUserId: 'bad',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      chatSvc.resolveOrCreateConversation({
        currentUser: student,
        targetUserId: stuId.toString(),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    mockUser.findById.mockResolvedValueOnce(null);
    await expect(
      chatSvc.resolveOrCreateConversation({
        currentUser: student,
        targetUserId: new mongoose.Types.ObjectId().toString(),
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // Student -> Instructor with NO courseId and no published course / no enrollment -> 403
    mockUser.findById.mockResolvedValueOnce(instructor);
    mockConversation.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    mockCourse.exists.mockResolvedValueOnce(false);
    mockCourse.find.mockReturnValueOnce(chain([]));
    await expect(
      chatSvc.resolveOrCreateConversation({
        currentUser: student,
        targetUserId: instId.toString(),
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Existing DIRECT conversation with new courseId updates courseId
    const existingDirect = makeConv({
      courseId: new mongoose.Types.ObjectId(),
    });
    mockUser.findById.mockResolvedValueOnce(instructor);
    mockConversation.findOne.mockResolvedValueOnce(existingDirect);
    mockCourse.findOne.mockReturnValueOnce(
      chain({ _id: courseId, instructorId: instId, status: 'PUBLISHED' }),
    );
    mockCourse.findById.mockReturnValueOnce(chain({ status: 'PUBLISHED' }));
    await chatSvc.resolveOrCreateConversation({
      currentUser: student,
      targetUserId: instId.toString(),
      courseId: courseId.toString(),
    });
    expect(existingDirect.save).toHaveBeenCalled();

    // assertConversationAccess guards
    expect(() =>
      chatSvc.assertConversationAccess(makeConv(), {
        ...student,
        status: 'BLOCKED',
      } as never),
    ).toThrow();
    expect(() =>
      chatSvc.assertConversationAccess(supportConv, instructor),
    ).toThrow();
    expect(() =>
      chatSvc.assertConversationAccess(
        makeConv({ participants: [admId] }),
        student,
      ),
    ).toThrow();

    // sendDirectMessage validation guards
    await expect(
      chatSvc.sendDirectMessage({
        conversationId: 'bad',
        senderId: stuId.toString(),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    mockUser.findById.mockResolvedValueOnce(null);
    mockConversation.findById.mockResolvedValueOnce(makeConv());
    await expect(
      chatSvc.sendDirectMessage({
        conversationId: convId.toString(),
        senderId: stuId.toString(),
        content: 'hi',
      }),
    ).rejects.toMatchObject({ statusCode: 401 });
    mockUser.findById.mockResolvedValueOnce(student);
    mockConversation.findById.mockResolvedValueOnce(makeConv());
    await expect(
      chatSvc.sendDirectMessage({
        conversationId: convId.toString(),
        senderId: stuId.toString(),
        content: '   ',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    mockUser.findById.mockResolvedValueOnce(student);
    mockConversation.findById.mockResolvedValueOnce(makeConv());
    await expect(
      chatSvc.sendDirectMessage({
        conversationId: convId.toString(),
        senderId: stuId.toString(),
        content: 'x'.repeat(4001),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('covers unread counts, listUserConversations, messages, sendDirectMessage, and markAsRead', async () => {
    const conv = makeConv();
    const supportConv = makeConv({
      conversationType: 'SUPPORT',
      supportRequesterId: stuId,
      unreadByAdmin: 1,
      unreadByRequester: 3,
      participants: [stuId],
    });

    mockConversation.find.mockReturnValueOnce(chain([conv, supportConv]));
    expect(await chatSvc.getUserTotalUnreadCount(student)).toBe(5);
    mockConversation.find.mockReturnValueOnce(chain([supportConv]));
    expect(await chatSvc.getUserTotalUnreadCount(admin)).toBe(1);

    mockConversation.find.mockReturnValueOnce(chain([conv, supportConv]));
    const listed = await chatSvc.listUserConversations({
      user: student,
      filter: 'SUPPORT',
      search: 'hỗ trợ',
    });
    expect(listed.total).toBe(1);

    // listConversationMessages
    mockConversation.findById.mockResolvedValueOnce(conv);
    mockDirectMessage.find.mockReturnValueOnce(
      chain([
        {
          _id: msgId,
          conversationId: convId,
          senderId: {
            _id: stuId,
            fullName: 'Stu',
            email: 's@t.com',
            role: 'STUDENT',
          },
          senderRole: 'STUDENT',
          content: 'hello',
          attachments: [],
          isRead: false,
          readAt: null,
          createdAt: new Date(),
        },
      ]),
    );
    const msgs = await chatSvc.listConversationMessages({
      conversationId: convId.toString(),
      user: student,
      before: msgId.toString(),
      limit: 10,
    });
    expect(msgs.messages).toHaveLength(1);
    expect(msgs.hasMore).toBe(false);

    // sendDirectMessage (DIRECT and SUPPORT)
    mockUser.findById.mockResolvedValueOnce(student);
    mockConversation.findById.mockResolvedValueOnce(conv);
    const createdMsg = {
      _id: msgId,
      conversationId: convId,
      senderId: {
        _id: stuId,
        fullName: 'Stu',
        email: 's@t.com',
        role: 'STUDENT',
      },
      senderRole: 'STUDENT',
      content: 'hello',
      attachments: [],
      isRead: false,
      readAt: null,
      createdAt: new Date(),
      populate: vi.fn().mockResolvedValue(undefined),
    };
    mockDirectMessage.create.mockResolvedValueOnce(createdMsg);
    mockConversation.findByIdAndUpdate.mockResolvedValueOnce(conv);
    const sent = await chatSvc.sendDirectMessage({
      conversationId: convId.toString(),
      senderId: stuId.toString(),
      content: 'hello',
    });
    expect(sent.recipientIds).toEqual([instId.toString()]);

    // sendDirectMessage SUPPORT from admin
    mockUser.findById.mockResolvedValueOnce(admin);
    mockConversation.findById.mockResolvedValueOnce(supportConv);
    mockDirectMessage.create.mockResolvedValueOnce(createdMsg);
    mockConversation.findByIdAndUpdate.mockResolvedValueOnce(supportConv);
    const sentSupport = await chatSvc.sendDirectMessage({
      conversationId: convId.toString(),
      senderId: admId.toString(),
      content: 'reply',
    });
    expect(sentSupport.recipientIds).toEqual([stuId.toString()]);

    // markConversationAsRead
    mockConversation.findById.mockResolvedValueOnce(conv);
    mockDirectMessage.updateMany.mockResolvedValueOnce({ modifiedCount: 2 });
    mockConversation.findByIdAndUpdate.mockResolvedValueOnce(conv);
    expect(
      (
        await chatSvc.markConversationAsRead({
          conversationId: convId.toString(),
          user: student,
        })
      ).updatedCount,
    ).toBe(2);

    mockConversation.findById.mockResolvedValueOnce(supportConv);
    mockDirectMessage.updateMany.mockResolvedValueOnce({ modifiedCount: 1 });
    mockConversation.findByIdAndUpdate.mockResolvedValueOnce(supportConv);
    expect(
      (
        await chatSvc.markConversationAsRead({
          conversationId: convId.toString(),
          user: admin,
        })
      ).updatedCount,
    ).toBe(1);
  });

  it('covers listChatContacts for all roles and attachment access checks', async () => {
    // Student contacts
    mockOrder.findOne.mockImplementation((q: { status?: unknown }) =>
      chain(q?.status === 'PAID' ? { _id: 'o1' } : null),
    );
    mockOrder.find.mockReturnValueOnce(chain([{ courseId }]));
    mockUserInteraction.find.mockReturnValueOnce(chain([]));
    mockHasEnrollment.mockResolvedValueOnce(true);
    mockCourse.find.mockReturnValueOnce(
      chain([
        {
          _id: courseId,
          title: 'TS',
          instructorId: {
            _id: instId,
            fullName: 'Bob',
            email: 'b@t.com',
            role: 'INSTRUCTOR',
          },
        },
      ]),
    );
    const stuContacts = await chatSvc.listChatContacts({
      user: student,
      search: 'bob',
    });
    expect(stuContacts).toHaveLength(1);

    // Instructor contacts
    mockCourse.find.mockReturnValueOnce(
      chain([{ _id: courseId, title: 'TS' }]),
    );
    mockOrder.find.mockReturnValueOnce(
      chain([
        {
          courseId,
          userId: {
            _id: stuId,
            fullName: 'Alice',
            email: 'a@t.com',
            role: 'STUDENT',
          },
        },
      ]),
    );
    mockUserInteraction.find.mockReturnValueOnce(chain([]));
    mockHasEnrollment.mockResolvedValueOnce(true);
    const instContacts = await chatSvc.listChatContacts({ user: instructor });
    expect(instContacts.length).toBeGreaterThanOrEqual(2);

    // Admin contacts
    mockUser.find.mockReturnValueOnce(
      chain([
        { _id: stuId, fullName: 'Alice', email: 'a@t.com', role: 'STUDENT' },
      ]),
    );
    const admContacts = await chatSvc.listChatContacts({ user: admin });
    expect(admContacts).toHaveLength(1);

    // Attachment access
    const conv = makeConv();
    const att = {
      url: '/api/v1/chat/files/abc.png',
      fileName: 'abc.png',
      fileType: 'IMAGE',
      mimeType: 'image/png',
      size: 10,
    };
    mockDirectMessage.findById.mockResolvedValueOnce({
      conversationId: convId,
      attachments: [att],
    });
    mockConversation.findById.mockResolvedValueOnce(conv);
    expect(
      await chatSvc.findAccessibleAttachment(msgId.toString(), 0, student),
    ).toEqual(att);

    mockDirectMessage.findOne.mockResolvedValueOnce({
      conversationId: convId,
      attachments: [att],
    });
    mockConversation.findById.mockResolvedValueOnce(conv);
    expect(
      await chatSvc.findAccessibleLocalAttachment('abc.png', student),
    ).toEqual(att);

    // Attachment validation & Cloudinary URL helper
    expect(chatSvc.isTrustedCloudinaryUrl('not-a-url')).toBe(false);
    expect(chatSvc.isTrustedCloudinaryUrl('https://evil.com/a.png')).toBe(
      false,
    );
    process.env.CLOUDINARY_NAME = 'mycloud';
    expect(
      chatSvc.isTrustedCloudinaryUrl(
        'https://res.cloudinary.com/other/image/upload/a.png',
      ),
    ).toBe(false);
    expect(
      chatSvc.isTrustedCloudinaryUrl(
        'https://res.cloudinary.com/mycloud/image/upload/a.png',
      ),
    ).toBe(true);

    // Too many / invalid attachments in sendDirectMessage
    mockUser.findById.mockResolvedValueOnce(student);
    mockConversation.findById.mockResolvedValueOnce(conv);
    await expect(
      chatSvc.sendDirectMessage({
        conversationId: convId.toString(),
        senderId: stuId.toString(),
        attachments: [att, att, att, att] as never,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    mockUser.findById.mockResolvedValueOnce(student);
    mockConversation.findById.mockResolvedValueOnce(conv);
    await expect(
      chatSvc.sendDirectMessage({
        conversationId: convId.toString(),
        senderId: stuId.toString(),
        attachments: [
          {
            url: 'https://evil.test/x.png',
            mimeType: 'image/png',
            size: 10,
            fileName: 'x.png',
            fileType: 'IMAGE',
          },
        ],
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    mockUser.findById.mockResolvedValueOnce(student);
    mockConversation.findById.mockResolvedValueOnce(conv);
    await expect(
      chatSvc.sendDirectMessage({
        conversationId: convId.toString(),
        senderId: stuId.toString(),
        attachments: [
          {
            url: '/api/v1/chat/files/a.exe',
            mimeType: 'application/x-msdownload',
            size: 10,
            fileName: 'a.exe',
            fileType: 'FILE',
          },
        ],
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    mockUser.findById.mockResolvedValueOnce(student);
    mockConversation.findById.mockResolvedValueOnce(conv);
    await expect(
      chatSvc.sendDirectMessage({
        conversationId: convId.toString(),
        senderId: stuId.toString(),
        attachments: [
          {
            url: '/api/v1/chat/files/a.png',
            mimeType: 'image/png',
            size: 99 * 1024 * 1024,
            fileName: 'a.png',
            fileType: 'IMAGE',
          },
        ],
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    mockUser.findById.mockResolvedValueOnce(student);
    mockConversation.findById.mockResolvedValueOnce(conv);
    await expect(
      chatSvc.sendDirectMessage({
        conversationId: convId.toString(),
        senderId: stuId.toString(),
        attachments: [
          {
            url: 'https://res.cloudinary.com/mycloud/image/upload/a.png',
            mimeType: 'image/png',
            size: 10,
            fileName: 'a.png',
            fileType: 'IMAGE',
            cloudinaryPublicId: '../bad',
          },
        ],
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    // Valid cloudinary attachment succeeds
    mockUser.findById.mockResolvedValueOnce(student);
    mockConversation.findById.mockResolvedValueOnce(conv);
    mockDirectMessage.create.mockResolvedValueOnce({
      _id: msgId,
      conversationId: convId,
      senderId: stuId,
      senderRole: 'STUDENT',
      content: '',
      attachments: [att],
      isRead: false,
      readAt: null,
      createdAt: new Date(),
      populate: vi.fn().mockResolvedValue(undefined),
    });
    mockConversation.findByIdAndUpdate.mockResolvedValueOnce(conv);
    const sentAtt = await chatSvc.sendDirectMessage({
      conversationId: convId.toString(),
      senderId: stuId.toString(),
      attachments: [
        {
          url: 'https://res.cloudinary.com/mycloud/image/upload/a.png',
          mimeType: 'image/png',
          size: 10,
          fileName: 'a.png',
          fileType: 'IMAGE',
          cloudinaryPublicId: 'purrfect/chat/img1',
        },
      ],
    });
    expect(sentAtt.message.attachments).toHaveLength(1);
    delete process.env.CLOUDINARY_NAME;

    // Additional filter & not-found guards
    mockConversation.find.mockReturnValueOnce(chain([conv]));
    await chatSvc.listUserConversations({ user: student, filter: 'DIRECT' });
    mockConversation.find.mockReturnValueOnce(chain([conv]));
    await chatSvc.listUserConversations({ user: student, filter: 'UNREAD' });
    mockConversation.find.mockReturnValueOnce(chain([conv]));
    await chatSvc.listUserConversations({ user: student, filter: 'STUDENT' });

    await expect(
      chatSvc.listConversationMessages({
        conversationId: 'bad',
        user: student,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    mockConversation.findById.mockResolvedValueOnce(null);
    await expect(
      chatSvc.listConversationMessages({
        conversationId: convId.toString(),
        user: student,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      chatSvc.markConversationAsRead({ conversationId: 'bad', user: student }),
    ).rejects.toMatchObject({ statusCode: 400 });
    mockConversation.findById.mockResolvedValueOnce(null);
    await expect(
      chatSvc.markConversationAsRead({
        conversationId: convId.toString(),
        user: student,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    mockDirectMessage.findById.mockResolvedValueOnce(null);
    await expect(
      chatSvc.findAccessibleAttachment(msgId.toString(), 0, student),
    ).rejects.toMatchObject({ statusCode: 404 });
    mockDirectMessage.findById.mockResolvedValueOnce({
      conversationId: convId,
      attachments: [att],
    });
    mockConversation.findById.mockResolvedValueOnce(null);
    await expect(
      chatSvc.findAccessibleAttachment(msgId.toString(), 0, student),
    ).rejects.toMatchObject({ statusCode: 404 });

    mockDirectMessage.findOne.mockResolvedValueOnce(null);
    await expect(
      chatSvc.findAccessibleLocalAttachment('missing.png', student),
    ).rejects.toMatchObject({ statusCode: 404 });
    mockDirectMessage.findOne.mockResolvedValueOnce({
      conversationId: convId,
      attachments: [att],
    });
    mockConversation.findById.mockResolvedValueOnce(null);
    await expect(
      chatSvc.findAccessibleLocalAttachment('abc.png', student),
    ).rejects.toMatchObject({ statusCode: 404 });

    // formatConversationDTO edge cases (ADMIN viewer on SUPPORT, student viewer on SUPPORT)
    const supportConv = makeConv({
      conversationType: 'SUPPORT',
      supportRequesterId: {
        _id: stuId,
        fullName: 'Stu',
        email: 's@t.com',
        role: 'STUDENT',
      },
      assignedAdminId: null,
      participants: [stuId],
    });
    expect(
      (await chatSvc.formatConversationDTO(supportConv, admin)).peer.role,
    ).toBe('STUDENT');
    expect(
      (await chatSvc.formatConversationDTO(supportConv, student)).peer.role,
    ).toBe('ADMIN');
    expect(
      chatSvc.getUnreadForUserInConv(
        makeConv({ unreadCounts: { [stuId.toString()]: 4 } }),
        student,
      ),
    ).toBe(4);
    expect(
      chatSvc.getUnreadForUserInConv(
        makeConv({ unreadCounts: undefined }),
        student,
      ),
    ).toBe(0);
  });
});
