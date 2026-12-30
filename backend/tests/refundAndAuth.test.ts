import mongoose from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockOrder,
  mockCourse,
  mockRefundCtor,
  mockRefund,
  mockUserInteraction,
  mockCertificate,
  mockUserCtor,
  mockUser,
  mockSystemConfig,
  mockNotification,
  mockQuizResult,
  mockOtpCtor,
  mockOtp,
  mockRefreshToken,
  mockSendOtpEmail,
  mockBcrypt,
  mockUploadStream,
} = vi.hoisted(() => {
  const mockRefund = {
    countDocuments: vi.fn(),
    findOne: vi.fn(),
    find: vi.fn(),
    findById: vi.fn(),
    updateOne: vi.fn(),
  };
  const mockRefundCtor = vi.fn(function (
    this: Record<string, unknown>,
    data: Record<string, unknown>,
  ) {
    Object.assign(this, data);
    this._id = new mongoose.Types.ObjectId();
    this.save = vi.fn().mockResolvedValue(this);
  });
  Object.assign(mockRefundCtor, mockRefund);

  const mockUser = {
    find: vi.fn(),
    findOne: vi.fn(),
    findById: vi.fn(),
    updateOne: vi.fn(),
  };
  const mockUserCtor = vi.fn(function (
    this: Record<string, unknown>,
    data: Record<string, unknown>,
  ) {
    Object.assign(this, data);
    this._id = new mongoose.Types.ObjectId();
    this.save = vi.fn().mockResolvedValue(this);
  });
  Object.assign(mockUserCtor, mockUser);

  const mockOtp = {
    countDocuments: vi.fn(),
    findOne: vi.fn(),
    updateMany: vi.fn(),
  };
  const mockOtpCtor = vi.fn(function (
    this: Record<string, unknown>,
    data: Record<string, unknown>,
  ) {
    Object.assign(this, data);
    this.save = vi.fn().mockResolvedValue(this);
  });
  Object.assign(mockOtpCtor, mockOtp);

  return {
    mockOrder: {
      findOne: vi.fn(),
      findById: vi.fn(),
      updateOne: vi.fn(),
    },
    mockCourse: {
      findById: vi.fn(),
      find: vi.fn(),
    },
    mockRefundCtor,
    mockRefund,
    mockUserInteraction: {
      find: vi.fn(),
      findOne: vi.fn(),
      deleteMany: vi.fn(),
    },
    mockCertificate: {
      findOne: vi.fn(),
    },
    mockUserCtor,
    mockUser,
    mockSystemConfig: {
      findOne: vi.fn(),
    },
    mockNotification: {
      create: vi.fn(),
    },
    mockQuizResult: {
      exists: vi.fn(),
    },
    mockOtpCtor,
    mockOtp,
    mockRefreshToken: {
      create: vi.fn(),
      findOne: vi.fn(),
      deleteOne: vi.fn(),
    },
    mockSendOtpEmail: vi.fn(),
    mockBcrypt: {
      compare: vi.fn(),
      genSalt: vi.fn(async () => 'salt'),
      hash: vi.fn(async (s: string) => `hash:${s}`),
    },
    mockUploadStream: vi.fn(),
  };
});

vi.mock('../src/models/Order', () => ({
  default: mockOrder,
  Order: mockOrder,
}));
vi.mock('../src/models/Course', () => ({ Course: mockCourse }));
vi.mock('../src/models/RefundRequest', () => ({ default: mockRefundCtor }));
vi.mock('../src/models/UserInteraction', () => ({
  UserInteraction: mockUserInteraction,
}));
vi.mock('../src/models/Certificate', () => ({ default: mockCertificate }));
vi.mock('../src/models/User', () => ({ User: mockUserCtor }));
vi.mock('../src/models/SystemConfig', () => ({ default: mockSystemConfig }));
vi.mock('../src/models/Notification', () => ({
  Notification: mockNotification,
}));
vi.mock('../src/models/QuizResult', () => ({ QuizResult: mockQuizResult }));
vi.mock('../src/models/Otp', () => ({ Otp: mockOtpCtor }));
vi.mock('../src/models/RefreshToken', () => ({
  RefreshToken: mockRefreshToken,
}));
vi.mock('../src/utils/mailer', () => ({
  sendOtpEmail: (...a: unknown[]) => mockSendOtpEmail(...a),
}));
vi.mock('bcryptjs', () => ({ default: mockBcrypt }));
vi.mock('../src/config/cloudinary', () => ({
  default: {
    uploader: { upload_stream: (...a: unknown[]) => mockUploadStream(...a) },
  },
}));

import * as authSvc from '../src/services/authService';
import * as refundSvc from '../src/services/refundService';

const chain = <T>(val: T) => {
  const c = {
    select: vi.fn(() => c),
    populate: vi.fn(() => c),
    sort: vi.fn(() => c),
    lean: vi.fn(async () => val),
    then: (res: (v: T) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve(val).then(res, rej),
  };
  return c;
};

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

describe('services/refundService', () => {
  const userId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();
  const instId = new mongoose.Types.ObjectId();
  const courseId = new mongoose.Types.ObjectId();
  const orderId = new mongoose.Types.ObjectId();
  const reqId = new mongoose.Types.ObjectId();

  const makeOrder = (overrides: Record<string, unknown> = {}) => ({
    _id: orderId,
    orderCode: 'ORD1',
    userId,
    courseId,
    amount: 200000,
    refundPoints: 200,
    status: 'PAID',
    createdAt: new Date(),
    save: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });

  function mockEligibleEval(
    overrides: {
      count?: number;
      existing?: unknown;
      quiz?: boolean;
      cert?: unknown;
    } = {},
  ) {
    mockSystemConfig.findOne
      .mockResolvedValueOnce({ valueText: '3' })
      .mockResolvedValueOnce({ valueText: '1000' });
    mockRefund.countDocuments.mockResolvedValueOnce(overrides.count ?? 0);
    mockRefund.findOne.mockResolvedValueOnce(overrides.existing ?? null);
    mockUserInteraction.find.mockReturnValueOnce(chain([]));
    mockCourse.findById.mockReturnValueOnce(chain({ sections: [] }));
    mockQuizResult.exists.mockResolvedValueOnce(overrides.quiz ?? false);
    mockCertificate.findOne.mockResolvedValueOnce(overrides.cert ?? null);
    mockUserInteraction.findOne.mockResolvedValueOnce(null);
  }

  it('evaluates eligibility branches and checkEligibility', async () => {
    await expect(
      refundSvc.checkEligibility(undefined, 'ORD1'),
    ).rejects.toMatchObject({ status: 401 });
    mockOrder.findOne.mockReturnValueOnce(chain(null));
    await expect(
      refundSvc.checkEligibility(userId, 'ORD1'),
    ).rejects.toMatchObject({ status: 404 });

    mockOrder.findOne.mockReturnValueOnce(
      chain(makeOrder({ status: 'FAILED' })),
    );
    expect(
      (await refundSvc.checkEligibility(userId, orderId.toString())).isEligible,
    ).toBe(false);

    mockOrder.findOne.mockReturnValueOnce(chain(makeOrder()));
    mockEligibleEval();
    expect((await refundSvc.checkEligibility(userId, 'ORD1')).isEligible).toBe(
      true,
    );

    // Exceeded max refunds
    mockSystemConfig.findOne
      .mockResolvedValueOnce({ valueText: '1' })
      .mockResolvedValueOnce({ valueText: '1000' });
    mockRefund.countDocuments.mockResolvedValueOnce(1);
    expect(
      (await refundSvc.evaluateRefundConditions(userId, makeOrder())).errorCode,
    ).toBe('EXCEEDED_MAX_REFUND_LIMIT');

    // Already requested
    mockSystemConfig.findOne
      .mockResolvedValueOnce({ valueText: '3' })
      .mockResolvedValueOnce({ valueText: '1000' });
    mockRefund.countDocuments.mockResolvedValueOnce(0);
    mockRefund.findOne.mockResolvedValueOnce({ _id: reqId });
    expect(
      (await refundSvc.evaluateRefundConditions(userId, makeOrder())).errorCode,
    ).toBe('ALREADY_REQUESTED');

    // Manual enrollment
    mockSystemConfig.findOne
      .mockResolvedValueOnce({ valueText: '3' })
      .mockResolvedValueOnce({ valueText: '1000' });
    mockRefund.countDocuments.mockResolvedValueOnce(0);
    mockRefund.findOne.mockResolvedValueOnce(null);
    expect(
      (
        await refundSvc.evaluateRefundConditions(
          userId,
          makeOrder({ isManualEnrollment: true }),
        )
      ).errorCode,
    ).toBe('MANUAL_ENROLLMENT_NON_REFUNDABLE');

    // Over 14 days
    mockSystemConfig.findOne
      .mockResolvedValueOnce({ valueText: '3' })
      .mockResolvedValueOnce({ valueText: '1000' });
    mockRefund.countDocuments.mockResolvedValueOnce(0);
    mockRefund.findOne.mockResolvedValueOnce(null);
    expect(
      (
        await refundSvc.evaluateRefundConditions(
          userId,
          makeOrder({ createdAt: new Date(Date.now() - 20 * 86400000) }),
        )
      ).errorCode,
    ).toBe('OVER_14_DAYS');

    // Certificate issued
    mockSystemConfig.findOne
      .mockResolvedValueOnce({ valueText: '3' })
      .mockResolvedValueOnce({ valueText: '1000' });
    mockRefund.countDocuments.mockResolvedValueOnce(0);
    mockRefund.findOne.mockResolvedValueOnce(null);
    mockUserInteraction.find.mockReturnValueOnce(chain([]));
    mockCourse.findById.mockReturnValueOnce(chain({ sections: [] }));
    mockQuizResult.exists.mockResolvedValueOnce(false);
    mockCertificate.findOne.mockResolvedValueOnce({ _id: 'cert1' });
    mockUserInteraction.findOne.mockResolvedValueOnce(null);
    expect(
      (await refundSvc.evaluateRefundConditions(userId, makeOrder())).errorCode,
    ).toBe('CERTIFICATE_ISSUED');

    // Submitted quiz blocks refund
    mockSystemConfig.findOne
      .mockResolvedValueOnce({ valueText: '3' })
      .mockResolvedValueOnce({ valueText: '1000' });
    mockRefund.countDocuments.mockResolvedValueOnce(0);
    mockRefund.findOne.mockResolvedValueOnce(null);
    mockUserInteraction.find.mockReturnValueOnce(chain([]));
    mockCourse.findById.mockReturnValueOnce(chain({ sections: [] }));
    mockQuizResult.exists.mockResolvedValueOnce({ _id: 'qz1' });
    expect(
      (await refundSvc.evaluateRefundConditions(userId, makeOrder())).errorCode,
    ).toBe('COMPLETED_3_OR_MORE');

    // Accessed 2+ paid lectures blocks refund
    const l1 = new mongoose.Types.ObjectId();
    const l2 = new mongoose.Types.ObjectId();
    mockSystemConfig.findOne
      .mockResolvedValueOnce({ valueText: '3' })
      .mockResolvedValueOnce({ valueText: '1000' });
    mockRefund.countDocuments.mockResolvedValueOnce(0);
    mockRefund.findOne.mockResolvedValueOnce(null);
    mockUserInteraction.find.mockReturnValueOnce(
      chain([
        { userId, courseId, metadata: { lectureId: l1.toString() } },
        { userId, courseId, metadata: { lectureId: l2.toString() } },
      ]),
    );
    mockCourse.findById.mockReturnValueOnce(
      chain({
        sections: [
          {
            lectures: [
              { _id: l1, title: 'L1', isPreview: false },
              { _id: l2, title: 'L2', isPreview: false },
            ],
          },
        ],
      }),
    );
    mockQuizResult.exists.mockResolvedValueOnce(false);
    expect(
      (await refundSvc.evaluateRefundConditions(userId, makeOrder())).errorCode,
    ).toBe('COMPLETED_3_OR_MORE');

    // Error guards on cancel/process/my/instructor
    await expect(
      refundSvc.getMyRefundRequests(undefined),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      refundSvc.getInstructorRefundRequests(undefined),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      refundSvc.cancelRefundRequest(undefined, 'A', 'id'),
    ).rejects.toMatchObject({ status: 401 });
    mockRefund.findOne.mockResolvedValueOnce(null);
    await expect(
      refundSvc.cancelRefundRequest(userId, 'A', 'id'),
    ).rejects.toMatchObject({ status: 404 });
    mockRefund.findOne.mockResolvedValueOnce({ status: 'APPROVED' });
    await expect(
      refundSvc.cancelRefundRequest(userId, 'A', 'id'),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      refundSvc.processAdminRefund(
        adminId,
        { action: 'BAD' as 'APPROVE' },
        'id',
      ),
    ).rejects.toMatchObject({ status: 400 });
    mockRefund.findById.mockResolvedValueOnce(null);
    await expect(
      refundSvc.processAdminRefund(adminId, { action: 'APPROVE' }, 'id'),
    ).rejects.toMatchObject({ status: 404 });
    mockRefund.findById.mockResolvedValueOnce({ status: 'APPROVED' });
    await expect(
      refundSvc.processAdminRefund(adminId, { action: 'APPROVE' }, 'id'),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('creates, cancels, lists, approves, rejects, and summarizes instructor refunds', async () => {
    await expect(
      refundSvc.createRefundRequest(undefined, 'A', {
        orderId: 'O',
        reason: 'r',
      }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      refundSvc.createRefundRequest(userId, 'A', { orderId: '', reason: '' }),
    ).rejects.toMatchObject({ status: 400 });

    mockOrder.findOne.mockResolvedValueOnce(makeOrder());
    mockEligibleEval();
    mockCourse.findById.mockResolvedValueOnce({ instructorId: instId });
    mockOrder.updateOne.mockResolvedValueOnce({ modifiedCount: 1 });
    mockUser.find.mockReturnValueOnce(chain([{ _id: adminId }]));
    mockNotification.create.mockResolvedValue({});
    const created = await refundSvc.createRefundRequest(userId, 'Alice', {
      orderId: orderId.toString(),
      reason: 'Need refund',
      notes: 'note',
    });
    expect(created.success).toBe(true);

    // Cancel
    const pendingReq = {
      _id: reqId,
      orderId,
      userId,
      courseId,
      amount: 200000,
      status: 'PENDING',
      save: vi.fn().mockResolvedValue(undefined),
    };
    mockRefund.findOne.mockResolvedValueOnce(pendingReq);
    mockOrder.findById.mockResolvedValueOnce(
      makeOrder({ status: 'REFUND_PENDING' }),
    );
    mockUser.find.mockReturnValueOnce(chain([{ _id: adminId }]));
    const cancelled = await refundSvc.cancelRefundRequest(
      userId,
      'Alice',
      reqId.toString(),
    );
    expect(cancelled.success).toBe(true);
    expect(pendingReq.status).toBe('CANCELLED');

    // My & Admin lists
    mockRefund.find.mockReturnValueOnce(chain([pendingReq]));
    expect((await refundSvc.getMyRefundRequests(userId)).requests).toHaveLength(
      1,
    );

    mockRefund.find.mockReturnValueOnce(
      chain([
        {
          userId: { fullName: 'Alice', email: 'a@t.com' },
          courseId: { title: 'TS' },
          orderId: { orderCode: 'ORD1' },
        },
      ]),
    );
    expect(
      (
        await refundSvc.getAdminRefundRequests({
          status: 'PENDING',
          search: 'alice',
        })
      ).requests,
    ).toHaveLength(1);

    // Admin approve
    mockRefund.findById.mockResolvedValueOnce({
      ...pendingReq,
      status: 'PENDING',
    });
    mockOrder.findById.mockResolvedValueOnce(
      makeOrder({ status: 'REFUND_PENDING' }),
    );
    mockSystemConfig.findOne.mockResolvedValueOnce({ valueText: '1000' });
    mockRefund.updateOne.mockResolvedValueOnce({ modifiedCount: 1 });
    mockOrder.updateOne.mockResolvedValueOnce({ modifiedCount: 1 });
    mockUser.updateOne.mockResolvedValueOnce({ matchedCount: 1 });
    mockUserInteraction.deleteMany.mockResolvedValueOnce({});
    mockRefund.findById.mockResolvedValueOnce({
      ...pendingReq,
      status: 'APPROVED',
    });
    const approved = await refundSvc.processAdminRefund(
      adminId,
      { action: 'APPROVE', adminNotes: 'ok' },
      reqId.toString(),
    );
    expect(approved.success).toBe(true);

    // Admin reject
    const rejReq = {
      ...pendingReq,
      status: 'PENDING',
      save: vi.fn().mockResolvedValue(undefined),
    };
    mockRefund.findById.mockResolvedValueOnce(rejReq);
    mockOrder.findById.mockResolvedValueOnce(
      makeOrder({ status: 'REFUND_PENDING' }),
    );
    const rejected = await refundSvc.processAdminRefund(
      adminId,
      { action: 'REJECT', rejectionReason: 'Not eligible' },
      reqId.toString(),
    );
    expect(rejected.success).toBe(true);
    expect(rejReq.status).toBe('REJECTED');

    // Instructor summary
    mockCourse.find.mockReturnValueOnce(chain([{ _id: courseId }]));
    mockRefund.find.mockReturnValueOnce(
      chain([
        { status: 'PENDING', orderId: { amount: 100000 } },
        { status: 'APPROVED', orderId: { amount: 200000 } },
        { status: 'REJECTED', orderId: { amount: 50000 } },
      ]),
    );
    const instSummary = await refundSvc.getInstructorRefundRequests(instId);
    expect(instSummary.data.approvedCount).toBe(1);
    expect(instSummary.data.refundedRevenue).toBe(200000);
  });
});

describe('services/authService', () => {
  const userId = new mongoose.Types.ObjectId();
  const makeUser = (overrides: Record<string, unknown> = {}) => ({
    _id: userId,
    email: 'a@test.com',
    fullName: 'Alice',
    role: 'STUDENT',
    status: 'ACTIVE',
    passwordHash: 'hash:pw1234',
    purrPoints: 0,
    save: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });

  it('covers checkEmail, resendRegisterOtp, verifyRegisterOtp, register, and login', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    mockRefreshToken.create.mockResolvedValue({});
    mockSendOtpEmail.mockResolvedValue(true);

    // checkEmail existing & new
    mockUser.findOne.mockResolvedValueOnce(makeUser());
    expect((await authSvc.checkEmail({ email: 'a@test.com' })).exists).toBe(
      true,
    );
    mockUser.findOne.mockResolvedValueOnce(null);
    mockOtp.updateMany.mockResolvedValue({});
    expect((await authSvc.checkEmail({ email: 'new@test.com' })).exists).toBe(
      false,
    );

    // resendRegisterOtp max limit, cooldown, success
    mockOtp.countDocuments.mockResolvedValueOnce(4);
    await expect(
      authSvc.resendRegisterOtp({ email: 'a@test.com' }),
    ).rejects.toMatchObject({ status: 429 });
    mockOtp.countDocuments.mockResolvedValueOnce(1);
    mockOtp.findOne.mockReturnValueOnce(chain({ createdAt: new Date() }));
    await expect(
      authSvc.resendRegisterOtp({ email: 'a@test.com' }),
    ).rejects.toMatchObject({ status: 429 });
    mockOtp.countDocuments.mockResolvedValueOnce(1);
    mockOtp.findOne.mockReturnValueOnce(
      chain({ createdAt: new Date(Date.now() - 120000) }),
    );
    expect(
      (await authSvc.resendRegisterOtp({ email: 'a@test.com' })).success,
    ).toBe(true);

    // verifyRegisterOtp
    mockOtp.findOne.mockResolvedValueOnce(null);
    await expect(
      authSvc.verifyRegisterOtp({ email: 'a@test.com', otp: '111111' }),
    ).rejects.toMatchObject({ status: 400 });
    mockOtp.findOne.mockResolvedValueOnce({ code: '123456' });
    expect(
      (await authSvc.verifyRegisterOtp({ email: 'a@test.com', otp: '123456' }))
        .success,
    ).toBe(true);

    // register
    mockUser.findOne.mockResolvedValueOnce(null);
    mockOtp.findOne.mockResolvedValueOnce({
      isUsed: false,
      save: vi.fn().mockResolvedValue(undefined),
    });
    const reg = await authSvc.register({
      email: 'new@test.com',
      password: 'password123',
      fullName: 'New User',
      otpCode: '123456',
    });
    expect(reg.success).toBe(true);
    expect(reg.accessToken).toBeTruthy();

    // login errors & success
    mockUser.findOne.mockResolvedValueOnce(null);
    await expect(
      authSvc.login({ email: 'x@t.com', password: 'pw' }),
    ).rejects.toMatchObject({ status: 404 });
    mockUser.findOne.mockResolvedValueOnce(
      makeUser({
        status: 'BLOCKED',
        lockedUntil: new Date(Date.now() + 86400000),
      }),
    );
    await expect(
      authSvc.login({ email: 'a@test.com', password: 'pw' }),
    ).rejects.toMatchObject({ status: 403 });
    mockUser.findOne.mockResolvedValueOnce(
      makeUser({ passwordHash: undefined }),
    );
    await expect(
      authSvc.login({ email: 'a@test.com', password: 'pw' }),
    ).rejects.toMatchObject({ status: 400 });
    mockUser.findOne.mockResolvedValueOnce(makeUser());
    mockBcrypt.compare.mockResolvedValueOnce(false);
    await expect(
      authSvc.login({ email: 'a@test.com', password: 'bad' }),
    ).rejects.toMatchObject({ status: 400 });
    mockUser.findOne.mockResolvedValueOnce(makeUser());
    mockBcrypt.compare.mockResolvedValueOnce(true);
    expect(
      (await authSvc.login({ email: 'a@test.com', password: 'ok' })).success,
    ).toBe(true);
    logSpy.mockRestore();
  });

  it('covers forgotPassword, verifyOtp, resetPassword, setGooglePassword, updateProfile, renew, Google OAuth, revoke, and uploadAvatar', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    mockRefreshToken.create.mockResolvedValue({});

    mockUser.findOne.mockResolvedValueOnce(makeUser());
    mockOtp.updateMany.mockResolvedValue({});
    expect(
      (await authSvc.forgotPassword({ email: 'a@test.com' })).success,
    ).toBe(true);

    mockOtp.findOne.mockResolvedValueOnce({ code: '123456' });
    expect(
      (await authSvc.verifyOtp({ email: 'a@test.com', code: '123456' }))
        .success,
    ).toBe(true);

    mockOtp.findOne.mockResolvedValueOnce({
      isUsed: false,
      save: vi.fn().mockResolvedValue(undefined),
    });
    mockUser.findOne.mockResolvedValueOnce(makeUser());
    expect(
      (
        await authSvc.resetPassword({
          email: 'a@test.com',
          code: '123456',
          newPassword: 'newpassword',
        })
      ).success,
    ).toBe(true);

    mockUser.findOne.mockResolvedValueOnce(makeUser({ googleId: undefined }));
    await expect(
      authSvc.setGooglePassword({
        email: 'a@test.com',
        password: 'newpassword',
      }),
    ).rejects.toMatchObject({ status: 403 });
    mockUser.findOne.mockResolvedValueOnce(
      makeUser({ googleId: 'g1', passwordHash: undefined }),
    );
    expect(
      (
        await authSvc.setGooglePassword({
          email: 'a@test.com',
          password: 'newpassword',
        })
      ).success,
    ).toBe(true);

    // updateProfile
    const actor = makeUser({ role: 'INSTRUCTOR' });
    expect(
      (
        await authSvc.updateProfile(actor as never, {
          fullName: 'Bob',
          phoneNumber: '0912345678',
          bio: 'hi',
          avatarUrl: 'https://img',
        })
      ).success,
    ).toBe(true);
    await expect(
      authSvc.updateProfile(actor as never, { phoneNumber: '123' }),
    ).rejects.toMatchObject({ status: 400 });

    // renewAccessToken
    await expect(authSvc.renewAccessToken(undefined)).rejects.toMatchObject({
      status: 400,
    });
    mockRefreshToken.findOne.mockResolvedValueOnce(null);
    await expect(authSvc.renewAccessToken('bad')).rejects.toMatchObject({
      status: 401,
    });
    const { refreshToken } = await authSvc.generateTokens(
      userId.toString(),
      'a@test.com',
      'STUDENT',
    );
    mockRefreshToken.findOne.mockResolvedValueOnce({
      expiresAt: new Date(Date.now() + 86400000),
    });
    mockUser.findById.mockResolvedValueOnce(makeUser());
    expect((await authSvc.renewAccessToken(refreshToken)).success).toBe(true);

    // revokeRefreshToken
    mockRefreshToken.deleteOne.mockResolvedValueOnce({});
    await authSvc.revokeRefreshToken(refreshToken);

    // Google OAuth
    delete process.env.GOOGLE_CLIENT_ID;
    expect(await authSvc.authenticateGoogleUser('code', 'http://cb')).toEqual({
      failure: 'google_oauth_not_configured',
    });
    process.env.GOOGLE_CLIENT_ID = 'id';
    process.env.GOOGLE_CLIENT_SECRET = 'sec';
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ error: 'bad' }, { status: 400 }),
        ),
    );
    expect(await authSvc.authenticateGoogleUser('code', 'http://cb')).toEqual({
      failure: 'google_token_exchange_failed',
    });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ access_token: 'gat' }))
        .mockResolvedValueOnce(Response.json({})),
    );
    expect(await authSvc.authenticateGoogleUser('code', 'http://cb')).toEqual({
      failure: 'cannot_fetch_google_user',
    });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ access_token: 'gat' }))
        .mockResolvedValueOnce(
          Response.json({
            email: 'g@test.com',
            name: 'G',
            picture: 'pic',
            id: 'gid',
          }),
        ),
    );
    mockUser.findOne.mockResolvedValueOnce(null);
    expect(
      await authSvc.authenticateGoogleUser('code', 'http://cb'),
    ).toHaveProperty('accessToken');

    // Validation error branches
    await expect(authSvc.checkEmail({})).rejects.toMatchObject({ status: 400 });
    await expect(authSvc.resendRegisterOtp({})).rejects.toMatchObject({
      status: 400,
    });
    await expect(authSvc.verifyRegisterOtp({})).rejects.toMatchObject({
      status: 400,
    });
    await expect(authSvc.login({})).rejects.toMatchObject({ status: 400 });
    await expect(authSvc.register({})).rejects.toMatchObject({ status: 400 });
    await expect(
      authSvc.register({
        email: 'a@t.com',
        password: '123',
        otpCode: '123456',
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(authSvc.forgotPassword({})).rejects.toMatchObject({
      status: 400,
    });
    await expect(authSvc.verifyOtp({})).rejects.toMatchObject({ status: 400 });
    await expect(authSvc.resetPassword({})).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      authSvc.resetPassword({
        email: 'a@t.com',
        code: '123456',
        newPassword: '123',
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(authSvc.setGooglePassword({})).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      authSvc.setGooglePassword({ email: 'a@t.com', password: '123' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(authSvc.updateProfile(undefined, {})).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      authSvc.updateProfile(actor as never, { fullName: '  ' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      authSvc.updateProfile(actor as never, { fullName: 'a'.repeat(101) }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      authSvc.updateProfile(actor as never, { bio: 'x'.repeat(501) }),
    ).rejects.toMatchObject({ status: 400 });

    // Not-found / already-exists / blocked / invalid-OTP branches
    mockUser.findOne.mockResolvedValueOnce(makeUser());
    await expect(
      authSvc.register({
        email: 'a@t.com',
        password: 'password123',
        otpCode: '123456',
      }),
    ).rejects.toMatchObject({ status: 400 });
    mockUser.findOne.mockResolvedValueOnce(null);
    mockOtp.findOne.mockResolvedValueOnce(null);
    await expect(
      authSvc.register({
        email: 'new2@t.com',
        password: 'password123',
        otpCode: '000000',
      }),
    ).rejects.toMatchObject({ status: 400 });
    mockUser.findOne.mockResolvedValueOnce(null);
    await expect(
      authSvc.forgotPassword({ email: 'miss@t.com' }),
    ).rejects.toMatchObject({ status: 404 });
    mockOtp.findOne.mockResolvedValueOnce(null);
    await expect(
      authSvc.verifyOtp({ email: 'a@t.com', code: '000000' }),
    ).rejects.toMatchObject({ status: 400 });
    mockOtp.findOne.mockResolvedValueOnce(null);
    await expect(
      authSvc.resetPassword({
        email: 'a@t.com',
        code: '000000',
        newPassword: 'password123',
      }),
    ).rejects.toMatchObject({ status: 400 });
    mockUser.findOne.mockResolvedValueOnce(null);
    await expect(
      authSvc.setGooglePassword({
        email: 'miss@t.com',
        password: 'password123',
      }),
    ).rejects.toMatchObject({ status: 404 });
    mockUser.findOne.mockResolvedValueOnce(
      makeUser({ googleId: 'g1', passwordHash: 'has' }),
    );
    await expect(
      authSvc.setGooglePassword({ email: 'a@t.com', password: 'password123' }),
    ).rejects.toMatchObject({ status: 403 });
    mockUploadStream.mockImplementationOnce((_opts, cb) => ({
      end: () => cb(new Error('cloud err')),
    }));
    await expect(
      authSvc.uploadAvatar(
        {
          originalname: 'av.png',
          mimetype: 'image/png',
          size: 100,
          buffer: Buffer.from('x'),
        } as Express.Multer.File,
        actor as never,
      ),
    ).rejects.toMatchObject({ status: 500 });

    // uploadAvatar
    await expect(
      authSvc.uploadAvatar(undefined, actor as never),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      authSvc.uploadAvatar(
        {
          originalname: 'bad.txt',
          mimetype: 'text/plain',
          size: 10,
        } as Express.Multer.File,
        actor as never,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      authSvc.uploadAvatar(
        {
          originalname: 'big.png',
          mimetype: 'image/png',
          size: 6 * 1024 * 1024,
        } as Express.Multer.File,
        actor as never,
      ),
    ).rejects.toMatchObject({ status: 400 });
    mockUploadStream.mockImplementationOnce((_opts, cb) => ({
      end: () => cb(null, { secure_url: 'https://cdn/av.png' }),
    }));
    const av = await authSvc.uploadAvatar(
      {
        originalname: 'av.png',
        mimetype: 'image/png',
        size: 100,
        buffer: Buffer.from('x'),
      } as Express.Multer.File,
      actor as never,
    );
    expect(av.avatarUrl).toBe('https://cdn/av.png');
    logSpy.mockRestore();
    errSpy.mockRestore();
  });
});
