import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockAuthService,
  mockChatService,
  mockChatAttachment,
  mockChatSocket,
  mockCloudinary,
} = vi.hoisted(() => ({
  mockAuthService: {
    checkEmail: vi.fn(),
    resendRegisterOtp: vi.fn(),
    verifyRegisterOtp: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
    renewAccessToken: vi.fn(),
    forgotPassword: vi.fn(),
    verifyOtp: vi.fn(),
    resetPassword: vi.fn(),
    setGooglePassword: vi.fn(),
    uploadAvatar: vi.fn(),
    updateProfile: vi.fn(),
    revokeRefreshToken: vi.fn(),
    authenticateGoogleUser: vi.fn(),
  },
  mockChatService: {
    ALLOWED_CHAT_IMAGE_MIMES: new Set(['image/png', 'image/jpeg']),
    ALLOWED_CHAT_MIMES: new Set(['image/png', 'image/jpeg', 'application/pdf']),
    ChatHttpError: class ChatHttpError extends Error {
      constructor(
        public statusCode: number,
        message: string,
      ) {
        super(message);
      }
    },
    findAccessibleAttachment: vi.fn(),
    findAccessibleLocalAttachment: vi.fn(),
    formatConversationDTO: vi.fn(),
    getUserTotalUnreadCount: vi.fn(),
    isTrustedCloudinaryUrl: vi.fn(),
    isValidObjectIdString: vi.fn(),
    listChatContacts: vi.fn(),
    listConversationMessages: vi.fn(),
    listUserConversations: vi.fn(),
    markConversationAsRead: vi.fn(),
    resolveOrCreateConversation: vi.fn(),
    sendDirectMessage: vi.fn(),
  },
  mockChatAttachment: {
    CHAT_UPLOAD_DIR: '/tmp/chat',
    isCloudinaryConfigured: vi.fn(),
    storeChatAttachment: vi.fn(),
  },
  mockChatSocket: {
    emitMessagesReadEvent: vi.fn(),
    emitNewMessageEvent: vi.fn(),
  },
  mockCloudinary: {
    utils: {
      private_download_url: vi.fn(),
    },
  },
}));

vi.mock('../src/services/authService', () => mockAuthService);
vi.mock('../src/services/chatService', () => mockChatService);
vi.mock('../src/services/chatAttachmentService', () => mockChatAttachment);
vi.mock('../src/socket/chatSocket', () => mockChatSocket);
vi.mock('../src/config/cloudinary', () => ({ default: mockCloudinary }));

import * as authCtrl from '../src/controllers/authController';
import * as chatCtrl from '../src/controllers/chatController';
import { ServiceError } from '../src/utils/ServiceError';

const origEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  process.env = { ...origEnv };
});

afterEach(() => {
  process.env = { ...origEnv };
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockRes() {
  const headers: Record<string, string> = {};
  return {
    statusCode: 200,
    body: undefined as unknown,
    redirectUrl: undefined as string | undefined,
    headers,
    headersSent: false,
    cookie: vi.fn(),
    clearCookie: vi.fn(),
    setHeader: vi.fn((k: string, v: string) => {
      headers[k] = v;
    }),
    removeHeader: vi.fn((k: string) => {
      delete headers[k];
    }),
    destroy: vi.fn(),
    send: vi.fn(function (this: { body: unknown }, b: unknown) {
      this.body = b;
      return this;
    }),
    sendFile: vi.fn(
      (_name: string, _opts: unknown, cb: (err?: Error) => void) => cb(),
    ),
    redirect: vi.fn(function (this: { redirectUrl?: string }, url: string) {
      this.redirectUrl = url;
    }),
    status: vi.fn(function (this: { statusCode: number }, code: number) {
      this.statusCode = code;
      return this;
    }),
    json: vi.fn(function (this: { body: unknown }, payload: unknown) {
      this.body = payload;
      return this;
    }),
  };
}

describe('controllers/authController', () => {
  it('handles cookies, all REST endpoints, ServiceError, and unexpected errors', async () => {
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const req = {
      body: { email: 'a@test.com', refreshToken: 'rt1' },
      cookies: { refreshToken: 'rt2' },
      query: {},
      file: undefined,
      user: { _id: 'u1', email: 'a@test.com', fullName: 'A', role: 'STUDENT' },
    };

    const endpoints: Array<
      [keyof typeof authCtrl, keyof typeof mockAuthService, number]
    > = [
      ['checkEmail', 'checkEmail', 200],
      ['resendRegisterOtp', 'resendRegisterOtp', 200],
      ['verifyRegisterOtp', 'verifyRegisterOtp', 200],
      ['login', 'login', 200],
      ['register', 'register', 201],
      ['refreshTokenHandler', 'renewAccessToken', 200],
      ['forgotPassword', 'forgotPassword', 200],
      ['verifyOtp', 'verifyOtp', 200],
      ['resetPassword', 'resetPassword', 200],
      ['setGooglePassword', 'setGooglePassword', 200],
      ['uploadAvatar', 'uploadAvatar', 200],
      ['updateProfile', 'updateProfile', 200],
    ];

    for (const [ctrlName, svcName, status] of endpoints) {
      mockAuthService[svcName].mockResolvedValueOnce({
        success: true,
        accessToken: 'at',
        refreshToken: 'rt',
      });
      const rOk = mockRes();
      await (authCtrl[ctrlName] as (a: unknown, b: unknown) => Promise<void>)(
        req,
        rOk,
      );
      expect(rOk.statusCode).toBe(status);

      mockAuthService[svcName].mockRejectedValueOnce(
        new ServiceError(400, { success: false }),
      );
      const rSe = mockRes();
      await (authCtrl[ctrlName] as (a: unknown, b: unknown) => Promise<void>)(
        req,
        rSe,
      );
      expect(rSe.statusCode).toBe(400);

      mockAuthService[svcName].mockRejectedValueOnce(new Error('boom'));
      const rErr = mockRes();
      await (authCtrl[ctrlName] as (a: unknown, b: unknown) => Promise<void>)(
        req,
        rErr,
      );
      expect(rErr.statusCode).toBe(
        ctrlName === 'refreshTokenHandler' ? 401 : 500,
      );
    }

    const rLog1 = mockRes();
    mockAuthService.revokeRefreshToken.mockResolvedValueOnce(undefined);
    await authCtrl.logout(req as never, rLog1 as never);
    expect(rLog1.clearCookie).toHaveBeenCalled();

    const rLog2 = mockRes();
    mockAuthService.revokeRefreshToken.mockRejectedValueOnce(new Error('fail'));
    await authCtrl.logout({ body: {} } as never, rLog2 as never);
    expect(rLog2.body).toEqual({
      success: true,
      message: 'Đăng xuất thành công',
    });

    const rMeUnauth = mockRes();
    await authCtrl.getMe({} as never, rMeUnauth as never);
    expect(rMeUnauth.statusCode).toBe(401);

    const rMe = mockRes();
    await authCtrl.getMe(req as never, rMe as never);
    expect((rMe.body as { success: boolean }).success).toBe(true);
    errSpy.mockRestore();
  });

  it('handles Google auth URL and OAuth callback flows', async () => {
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    delete process.env.GOOGLE_CLIENT_ID;
    const rNoId = mockRes();
    await authCtrl.getGoogleAuthUrl({} as never, rNoId as never);
    expect((rNoId.body as { configured: boolean }).configured).toBe(false);

    process.env.GOOGLE_CLIENT_ID = 'gid-123';
    process.env.GOOGLE_CALLBACK_URL =
      'https://app.test/api/auth/google/callback/';
    process.env.CLIENT_URL = 'https://app.test/';
    const rUrl = mockRes();
    await authCtrl.getGoogleAuthUrl({} as never, rUrl as never);
    expect((rUrl.body as { url: string }).url).toContain('gid-123');

    const rMiss = mockRes();
    await authCtrl.handleGoogleCallback({ query: {} } as never, rMiss as never);
    expect(rMiss.redirectUrl).toContain('missing_google_code');

    mockAuthService.authenticateGoogleUser.mockResolvedValueOnce({
      failure: 'blocked',
    });
    const rFail = mockRes();
    await authCtrl.handleGoogleCallback(
      { query: { code: 'abc' } } as never,
      rFail as never,
    );
    expect(rFail.redirectUrl).toContain('auth_error=blocked');

    mockAuthService.authenticateGoogleUser.mockResolvedValueOnce({
      accessToken: 'at',
      refreshToken: 'rt',
    });
    const rOk = mockRes();
    await authCtrl.handleGoogleCallback(
      { query: { code: 'abc' } } as never,
      rOk as never,
    );
    expect(rOk.redirectUrl).toContain('google_login=success');

    mockAuthService.authenticateGoogleUser.mockRejectedValueOnce(
      new Error('boom'),
    );
    const rErr = mockRes();
    await authCtrl.handleGoogleCallback(
      { query: { code: 'abc' } } as never,
      rErr as never,
    );
    expect(rErr.redirectUrl).toContain('google_internal_error');
    errSpy.mockRestore();
  });
});

describe('controllers/chatController', () => {
  const user = {
    _id: { toString: () => 'u1' },
    email: 'a@test.com',
    role: 'STUDENT',
  };

  it('handles unauthenticated, success, and error responses for chat endpoints', async () => {
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const rUnauth = mockRes();
    await chatCtrl.getSocketToken({} as never, rUnauth as never);
    expect(rUnauth.statusCode).toBe(401);

    for (const fn of [
      chatCtrl.getUnreadCount,
      chatCtrl.getContacts,
      chatCtrl.getConversations,
      chatCtrl.createOrOpenConversation,
      chatCtrl.getMessages,
      chatCtrl.postMessage,
      chatCtrl.markAsRead,
      chatCtrl.uploadChatAttachment,
      chatCtrl.getChatAttachment,
      chatCtrl.serveLocalChatFile,
    ]) {
      const ru = mockRes();
      await fn({ query: {}, params: {}, body: {} } as never, ru as never);
      expect(ru.statusCode).toBe(401);
    }

    const rTok = mockRes();
    await chatCtrl.getSocketToken({ user } as never, rTok as never);
    expect((rTok.body as { success: boolean }).success).toBe(true);

    mockChatService.getUserTotalUnreadCount.mockResolvedValueOnce(3);
    const rUnread = mockRes();
    await chatCtrl.getUnreadCount({ user } as never, rUnread as never);
    expect(rUnread.body).toEqual({ success: true, unreadCount: 3 });

    mockChatService.listChatContacts.mockResolvedValueOnce([]);
    const rContacts = mockRes();
    await chatCtrl.getContacts(
      { user, query: {} } as never,
      rContacts as never,
    );
    expect(rContacts.statusCode).toBe(200);

    mockChatService.listUserConversations.mockResolvedValueOnce({
      items: [],
      total: 0,
    });
    const rConvs = mockRes();
    await chatCtrl.getConversations(
      { user, query: {} } as never,
      rConvs as never,
    );
    expect(rConvs.statusCode).toBe(200);

    mockChatService.resolveOrCreateConversation.mockResolvedValueOnce({
      _id: 'c1',
    });
    mockChatService.formatConversationDTO.mockResolvedValueOnce({ id: 'c1' });
    const rCreate = mockRes();
    await chatCtrl.createOrOpenConversation(
      { user, body: {} } as never,
      rCreate as never,
    );
    expect(rCreate.body).toEqual({ success: true, data: { id: 'c1' } });

    mockChatService.listConversationMessages.mockResolvedValueOnce({
      messages: [],
      hasMore: false,
    });
    const rMsgs = mockRes();
    await chatCtrl.getMessages(
      { user, params: { id: 'c1' }, query: { before: 'x' } } as never,
      rMsgs as never,
    );
    expect(rMsgs.statusCode).toBe(200);

    mockChatService.sendDirectMessage.mockResolvedValueOnce({
      conversation: { _id: 'c1' },
      message: { _id: 'm1' },
      recipientIds: ['u2'],
      isSupportFromRequester: false,
    });
    const rPost = mockRes();
    await chatCtrl.postMessage(
      { user, params: { id: 'c1' }, body: { content: 'hi' } } as never,
      rPost as never,
    );
    expect(rPost.statusCode).toBe(201);
    expect(mockChatSocket.emitNewMessageEvent).toHaveBeenCalled();

    mockChatService.markConversationAsRead.mockResolvedValueOnce({
      conversation: { _id: 'c1' },
      updatedCount: 2,
      readAt: new Date(),
    });
    const rRead = mockRes();
    await chatCtrl.markAsRead(
      { user, params: { id: 'c1' } } as never,
      rRead as never,
    );
    expect(mockChatSocket.emitMessagesReadEvent).toHaveBeenCalled();

    mockChatAttachment.storeChatAttachment.mockResolvedValueOnce({
      success: true,
    });
    const rUp = mockRes();
    await chatCtrl.uploadChatAttachment({ user } as never, rUp as never);
    expect(rUp.statusCode).toBe(200);

    // ChatHttpError and generic error paths
    mockChatService.getUserTotalUnreadCount.mockRejectedValueOnce(
      new mockChatService.ChatHttpError(403, 'denied'),
    );
    const r403 = mockRes();
    await chatCtrl.getUnreadCount({ user } as never, r403 as never);
    expect(r403.statusCode).toBe(403);

    mockChatService.getUserTotalUnreadCount.mockRejectedValueOnce(
      new Error('unexpected'),
    );
    const r500 = mockRes();
    await chatCtrl.getUnreadCount({ user } as never, r500 as never);
    expect(r500.statusCode).toBe(500);
    errSpy.mockRestore();
  });

  it('handles getChatAttachment and serveLocalChatFile paths', async () => {
    const validFile = '12345678-1234-1234-1234-1234567890ab-test.png';

    mockChatService.isValidObjectIdString.mockReturnValueOnce(false);
    const rBad = mockRes();
    await chatCtrl.getChatAttachment(
      { user, query: { messageId: 'bad' } } as never,
      rBad as never,
    );
    expect(rBad.statusCode).toBe(400);

    mockChatService.isValidObjectIdString.mockReturnValue(true);
    mockChatService.findAccessibleAttachment.mockResolvedValueOnce({
      url: `/api/v1/chat/files/${validFile}`,
      mimeType: 'image/png',
      fileName: 'test.png',
    });
    const rLocal = mockRes();
    await chatCtrl.getChatAttachment(
      { user, query: { messageId: '507f1f77bcf86cd799439011' } } as never,
      rLocal as never,
    );
    expect(rLocal.sendFile).toHaveBeenCalled();

    mockChatService.findAccessibleAttachment.mockResolvedValueOnce({
      url: '/api/v1/chat/files/../../etc/passwd',
      mimeType: 'text/plain',
      fileName: 'passwd',
    });
    const rBadLocal = mockRes();
    await chatCtrl.getChatAttachment(
      { user, query: { messageId: '507f1f77bcf86cd799439011' } } as never,
      rBadLocal as never,
    );
    expect(rBadLocal.statusCode).toBe(404);

    mockChatService.findAccessibleAttachment.mockResolvedValueOnce({
      url: 'https://evil.test/a.png',
      mimeType: 'image/png',
      fileName: 'a.png',
    });
    mockChatService.isTrustedCloudinaryUrl.mockReturnValueOnce(false);
    const rUntrusted = mockRes();
    await chatCtrl.getChatAttachment(
      { user, query: { messageId: '507f1f77bcf86cd799439011' } } as never,
      rUntrusted as never,
    );
    expect(rUntrusted.statusCode).toBe(400);

    mockChatService.findAccessibleAttachment.mockResolvedValueOnce({
      url: 'https://res.cloudinary.com/demo/image/upload/a.png',
      mimeType: 'image/png',
      fileName: 'a.png',
      cloudinaryPublicId: 'p1',
      resourceType: 'image',
    });
    mockChatService.isTrustedCloudinaryUrl.mockReturnValueOnce(true);
    mockChatAttachment.isCloudinaryConfigured.mockReturnValueOnce(true);
    mockCloudinary.utils.private_download_url.mockReturnValueOnce(
      'https://res.cloudinary.com/signed',
    );
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(Buffer.from('img'), { status: 200 }),
        ),
    );
    const rCloud = mockRes();
    await chatCtrl.getChatAttachment(
      { user, query: { messageId: '507f1f77bcf86cd799439011' } } as never,
      rCloud as never,
    );
    expect(rCloud.send).toHaveBeenCalled();

    mockChatService.findAccessibleAttachment.mockResolvedValueOnce({
      url: 'https://res.cloudinary.com/demo/image/upload/b.png',
      mimeType: 'image/png',
      fileName: 'b.png',
    });
    mockChatService.isTrustedCloudinaryUrl.mockReturnValueOnce(true);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 })),
    );
    const rUpFail = mockRes();
    await chatCtrl.getChatAttachment(
      { user, query: { messageId: '507f1f77bcf86cd799439011' } } as never,
      rUpFail as never,
    );
    expect(rUpFail.statusCode).toBe(502);

    // Upstream OK fallback without signed URL
    mockChatService.findAccessibleAttachment.mockResolvedValueOnce({
      url: 'https://res.cloudinary.com/demo/image/upload/c.png',
      mimeType: 'image/png',
      fileName: 'c.png',
    });
    mockChatService.isTrustedCloudinaryUrl.mockReturnValueOnce(true);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(Buffer.from('ok'), { status: 200 }),
        ),
    );
    const rUpOk = mockRes();
    await chatCtrl.getChatAttachment(
      { user, query: { messageId: '507f1f77bcf86cd799439011' } } as never,
      rUpOk as never,
    );
    expect(rUpOk.send).toHaveBeenCalled();

    // sendLocalFile error branch (headersSent=false -> 404, headersSent=true -> destroy)
    mockChatService.findAccessibleLocalAttachment.mockResolvedValueOnce({
      mimeType: 'application/pdf',
      fileName: 'test.pdf',
    });
    const rSfErr = mockRes();
    rSfErr.sendFile.mockImplementationOnce(
      (_n: string, _o: unknown, cb: (e?: Error) => void) =>
        cb(new Error('ENOENT')),
    );
    await chatCtrl.serveLocalChatFile(
      { user, params: { fileName: validFile } } as never,
      rSfErr as never,
    );
    expect(rSfErr.statusCode).toBe(404);

    mockChatService.findAccessibleLocalAttachment.mockResolvedValueOnce({
      mimeType: 'application/pdf',
      fileName: 'test.pdf',
    });
    const rSfSent = mockRes();
    rSfSent.headersSent = true;
    rSfSent.sendFile.mockImplementationOnce(
      (_n: string, _o: unknown, cb: (e?: Error) => void) =>
        cb(new Error('EPIPE')),
    );
    await chatCtrl.serveLocalChatFile(
      { user, params: { fileName: validFile } } as never,
      rSfSent as never,
    );
    expect(rSfSent.destroy).toHaveBeenCalled();

    const rSrvBad = mockRes();
    await chatCtrl.serveLocalChatFile(
      { user, params: { fileName: 'bad' } } as never,
      rSrvBad as never,
    );
    expect(rSrvBad.statusCode).toBe(404);

    mockChatService.findAccessibleLocalAttachment.mockResolvedValueOnce({
      mimeType: 'image/png',
      fileName: 'test.png',
    });
    const rSrvOk = mockRes();
    await chatCtrl.serveLocalChatFile(
      { user, params: { fileName: validFile } } as never,
      rSrvOk as never,
    );
    expect(rSrvOk.sendFile).toHaveBeenCalled();
  });
});
