import mongoose from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockOrderCtor,
  mockOrder,
  mockCourse,
  mockCoupon,
  mockUserInteraction,
  mockUser,
  mockSystemConfig,
  mockWithdrawalCtor,
  mockWithdrawal,
  mockCertificate,
  mockRunPayment,
  mockCouponHolds,
  mockVnpay,
} = vi.hoisted(() => {
  const mockOrder = {
    findOne: vi.fn(),
    findOneAndUpdate: vi.fn(),
    findById: vi.fn(),
    find: vi.fn(),
    deleteOne: vi.fn(),
  };
  const mockOrderCtor = vi.fn(function (
    this: Record<string, unknown>,
    data: Record<string, unknown>,
  ) {
    Object.assign(this, data);
    this._id = new mongoose.Types.ObjectId();
    this.createdAt = new Date();
    this.save = vi.fn().mockResolvedValue(this);
    this.populate = vi.fn().mockResolvedValue(this);
  });
  Object.assign(mockOrderCtor, mockOrder);

  const mockWithdrawal = {
    find: vi.fn(),
    findById: vi.fn(),
  };
  const mockWithdrawalCtor = vi.fn(function (
    this: Record<string, unknown>,
    data: Record<string, unknown>,
  ) {
    Object.assign(this, data);
    this._id = new mongoose.Types.ObjectId();
    this.save = vi.fn().mockResolvedValue(this);
  });
  Object.assign(mockWithdrawalCtor, mockWithdrawal);

  return {
    mockOrderCtor,
    mockOrder,
    mockCourse: { findOne: vi.fn(), find: vi.fn(), updateOne: vi.fn() },
    mockCoupon: { findOneAndUpdate: vi.fn(), updateOne: vi.fn() },
    mockUserInteraction: {
      create: vi.fn(),
      deleteOne: vi.fn(),
      findOne: vi.fn(),
      aggregate: vi.fn(),
    },
    mockUser: {
      findById: vi.fn(),
      findOneAndUpdate: vi.fn(),
      updateOne: vi.fn(),
    },
    mockSystemConfig: { findOne: vi.fn() },
    mockWithdrawalCtor,
    mockWithdrawal,
    mockCertificate: { find: vi.fn() },
    mockRunPayment: vi.fn(async (_e, fn) => {
      const undos: Array<() => PromiseLike<unknown>> = [];
      const res = await fn(
        { inTransaction: () => false },
        (u: () => PromiseLike<unknown>) => undos.push(u),
      );
      if (process.env.__RUN_UNDOS__ === '1') {
        for (const u of undos) await u();
      }
      return res;
    }),
    mockCouponHolds: {
      claimLateCoupon: vi.fn(),
      releaseExpiredCouponHolds: vi.fn(),
    },
    mockVnpay: {
      createVNPayPaymentUrl: vi.fn(() => 'https://vnpay.test/pay'),
      verifyVNPaySignature: vi.fn(),
      getVNPayResponseMessage: vi.fn(() => 'Failed msg'),
      formatVNPayDate: vi.fn(() => '20261230000000'),
      sortObject: vi.fn((o: Record<string, string>) => o),
      buildQueryString: vi.fn(() => 'vnp_Amount=100'),
      normalizePriceVND: vi.fn((p: number) => p),
      vnpayAmountError: vi.fn((a: number) =>
        a > 0 && a < 10000 ? 'Min 10k' : undefined,
      ),
    },
  };
});

vi.mock('../src/models/Order', () => ({
  default: mockOrderCtor,
  Order: mockOrderCtor,
}));
vi.mock('../src/models/Course', () => ({ Course: mockCourse }));
vi.mock('../src/models/Coupon', () => ({ default: mockCoupon }));
vi.mock('../src/models/UserInteraction', () => ({
  UserInteraction: mockUserInteraction,
}));
vi.mock('../src/models/User', () => ({ User: mockUser }));
vi.mock('../src/models/SystemConfig', () => ({ default: mockSystemConfig }));
vi.mock('../src/models/WithdrawalRequest', () => ({
  default: mockWithdrawalCtor,
}));
vi.mock('../src/models/Certificate', () => ({ default: mockCertificate }));
vi.mock('../src/services/paymentSession', () => ({
  runPayment: mockRunPayment,
}));
vi.mock('../src/services/couponHolds', () => mockCouponHolds);
vi.mock('../src/utils/vnpay', () => mockVnpay);

import * as paySvc from '../src/services/paymentService';
import * as wSvc from '../src/services/withdrawalService';

const chain = <T>(val: T) => {
  const c = {
    select: vi.fn(() => c),
    populate: vi.fn(() => c),
    sort: vi.fn(() => c),
    session: vi.fn(() => c),
    allowDiskUse: vi.fn(() => c),
    lean: vi.fn(async () => val),
    orFail: vi.fn(async () => val),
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
});

describe('services/paymentService', () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const courseId = new mongoose.Types.ObjectId();

  it('returns pointWallet and checks enrollment states', async () => {
    mockUser.findById.mockReturnValueOnce(chain({ purrPoints: 250 }));
    mockSystemConfig.findOne.mockResolvedValueOnce({ valueText: '1000' });
    expect(await paySvc.pointWallet(userId)).toEqual({
      balance: 250,
      rate: 1000,
    });

    expect(
      await paySvc.checkEnrollment(undefined, courseId.toString()),
    ).toEqual({ isEnrolled: false });

    mockCourse.findOne.mockReturnValueOnce(chain({ _id: courseId }));
    mockOrder.findOne.mockReturnValueOnce(chain({ status: 'REFUND_PENDING' }));
    expect((await paySvc.checkEnrollment(userId, 'ts-slug')).refundStatus).toBe(
      'REFUND_PENDING',
    );

    mockOrder.findOne.mockReturnValueOnce(chain({ status: 'PAID' }));
    expect(
      (await paySvc.checkEnrollment(userId, courseId.toString())).isEnrolled,
    ).toBe(true);

    mockOrder.findOne.mockReturnValueOnce(chain(null));
    mockUserInteraction.findOne.mockResolvedValueOnce({ _id: 'i1' });
    expect(
      (await paySvc.checkEnrollment(userId, courseId.toString())).isEnrolled,
    ).toBe(true);
  });

  it('handles createPaymentUrl, directCheckout (FREE, PURR_POINTS, already enrolled), and errors', async () => {
    await expect(
      paySvc.createPaymentUrl(undefined, { courseId: 'c' }, '127.0.0.1'),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      paySvc.directCheckout(userId, { courseId: '' }),
    ).rejects.toMatchObject({ status: 400 });

    // Already enrolled (direct returns success)
    mockCourse.findOne.mockReturnValueOnce(
      chain({ _id: courseId, price: 100000, title: 'TS' }),
    );
    mockOrder.findOne.mockReturnValueOnce(chain({ _id: 'o1', status: 'PAID' }));
    mockUser.findById.mockReturnValueOnce(chain({ purrPoints: 50 }));
    const enrolled = await paySvc.directCheckout(userId, {
      courseId: courseId.toString(),
    });
    expect(enrolled.isEnrolled).toBe(true);

    // Already enrolled (gateway throws 400)
    mockCourse.findOne.mockReturnValueOnce(
      chain({ _id: courseId, price: 100000, title: 'TS' }),
    );
    mockOrder.findOne.mockReturnValueOnce(chain({ _id: 'o1', status: 'PAID' }));
    await expect(
      paySvc.createPaymentUrl(
        userId,
        { courseId: courseId.toString() },
        '127.0.0.1',
      ),
    ).rejects.toMatchObject({ status: 400 });

    // VNPAY checkout with coupon
    const now = new Date();
    mockCourse.findOne.mockReturnValueOnce(
      chain({
        _id: courseId,
        instructorId: new mongoose.Types.ObjectId(),
        price: 200000,
        discountPrice: 150000,
        title: 'TS',
      }),
    );
    mockOrder.findOne.mockReturnValueOnce(chain(null));
    mockCoupon.findOneAndUpdate.mockResolvedValueOnce({
      code: 'SAVE10',
      discountType: 'PERCENT',
      discountValue: 10,
      isActive: true,
      validFrom: now,
      validTo: now,
    });
    mockSystemConfig.findOne.mockReturnValueOnce(chain({ valueText: '1000' }));
    const vnp = await paySvc.createPaymentUrl(
      userId,
      { courseId: courseId.toString(), couponCode: 'save10' },
      '127.0.0.1',
      'http://localhost:5173',
    );
    expect(vnp.paymentUrl).toBe('https://vnpay.test/pay');

    // PURR_POINTS direct checkout (with undo callbacks exercised)
    process.env.__RUN_UNDOS__ = '1';
    mockCourse.findOne.mockReturnValueOnce(
      chain({ _id: courseId, price: 100000, title: 'TS' }),
    );
    mockOrder.findOne.mockReturnValueOnce(chain(null));
    mockSystemConfig.findOne.mockReturnValueOnce(chain({ valueText: '1000' }));
    mockUser.findOneAndUpdate.mockResolvedValueOnce({ purrPoints: 400 });
    mockUserInteraction.create.mockResolvedValueOnce([{ _id: 'i1' }]);
    mockCourse.updateOne.mockResolvedValueOnce({});
    const pts = await paySvc.directCheckout(userId, {
      courseId: courseId.toString(),
      paymentMethod: 'PURR_POINTS',
    });
    delete process.env.__RUN_UNDOS__;
    expect(pts.success).toBe(true);
    expect(pts.balance).toBe(400);

    // FREE direct checkout
    mockCourse.findOne.mockReturnValueOnce(
      chain({ _id: courseId, price: 0, title: 'Free' }),
    );
    mockOrder.findOne.mockReturnValueOnce(chain(null));
    mockSystemConfig.findOne.mockReturnValueOnce(chain(null));
    mockUserInteraction.create.mockResolvedValueOnce([{ _id: 'i2' }]);
    mockCourse.updateOne.mockResolvedValueOnce({});
    const freeRes = await paySvc.directCheckout(userId, {
      courseId: courseId.toString(),
      paymentMethod: 'FREE',
    });
    expect(freeRes.isFree).toBe(true);
  });

  it('handles vnpayReturn, vnpayIpn, getMyOrders, getGatewayOrderInfo, and completeGatewayPayment', async () => {
    mockVnpay.verifyVNPaySignature.mockReturnValueOnce(false);
    expect(
      await paySvc.vnpayIpn({ vnp_TxnRef: 'O1', vnp_SecureHash: 'h' }),
    ).toEqual({ RspCode: '97', Message: 'Checksum failed' });

    const orderDoc = {
      _id: new mongoose.Types.ObjectId(),
      orderCode: 'O1',
      userId,
      courseId,
      amount: 100000,
      status: 'PENDING',
      paymentMethod: 'VNPAY',
      couponCode: 'SAVE10',
      couponReserved: false,
      createdAt: new Date(),
      populate: vi.fn().mockResolvedValue(undefined),
    };
    mockVnpay.verifyVNPaySignature.mockReturnValueOnce(true);
    mockOrder.findOne.mockReturnValueOnce(chain(orderDoc));
    mockOrder.findOneAndUpdate.mockResolvedValueOnce({ ...orderDoc });
    mockUserInteraction.create.mockResolvedValueOnce([{ _id: 'i1' }]);
    mockCourse.updateOne.mockResolvedValueOnce({});
    const ipnOk = await paySvc.vnpayIpn({
      vnp_TxnRef: 'O1',
      vnp_SecureHash: 'h',
      vnp_Amount: '10000000',
      vnp_ResponseCode: '00',
      vnp_TransactionNo: 'TX1',
    });
    expect(ipnOk.RspCode).toBe('00');

    // vnpayReturn failed payment releases coupon
    const failOrder = { ...orderDoc, status: 'PENDING', couponReserved: true };
    mockVnpay.verifyVNPaySignature.mockReturnValueOnce(true);
    mockOrder.findOne.mockReturnValueOnce(chain(failOrder));
    mockOrder.findOneAndUpdate.mockResolvedValueOnce({ ...failOrder });
    const retFail = await paySvc.vnpayReturn({
      vnp_TxnRef: 'O1',
      vnp_SecureHash: 'h',
      vnp_Amount: '10000000',
      vnp_ResponseCode: '24',
    });
    expect(retFail.success).toBe(false);
    expect(mockCoupon.updateOne).toHaveBeenCalled();

    // already confirmed returns 02
    mockVnpay.verifyVNPaySignature.mockReturnValueOnce(true);
    mockOrder.findOne.mockReturnValueOnce(
      chain({ ...orderDoc, status: 'PAID' }),
    );
    expect(
      await paySvc.vnpayIpn({
        vnp_TxnRef: 'O1',
        vnp_SecureHash: 'h',
        vnp_Amount: '10000000',
        vnp_ResponseCode: '00',
      }),
    ).toEqual({ RspCode: '02', Message: 'Order already confirmed' });

    await expect(paySvc.getMyOrders(undefined)).rejects.toMatchObject({
      status: 401,
    });
    mockOrder.find.mockReturnValueOnce(chain([orderDoc]));
    expect((await paySvc.getMyOrders(userId)).orders).toHaveLength(1);

    await expect(paySvc.getGatewayOrderInfo('')).rejects.toMatchObject({
      status: 400,
    });
    mockOrder.findOne.mockReturnValueOnce(chain(null));
    await expect(paySvc.getGatewayOrderInfo('MISS')).rejects.toMatchObject({
      status: 404,
    });
    mockOrder.findOne.mockReturnValueOnce(chain(orderDoc));
    expect((await paySvc.getGatewayOrderInfo(['O1'])).success).toBe(true);

    mockOrder.findOne.mockResolvedValueOnce(orderDoc);
    await expect(
      paySvc.completeGatewayPayment({ orderCode: 'O1', cardNumber: '123' }),
    ).rejects.toMatchObject({ status: 400 });
    mockOrder.findOne.mockResolvedValueOnce(orderDoc);
    await expect(
      paySvc.completeGatewayPayment({ orderCode: 'O1', otp: '000000' }),
    ).rejects.toMatchObject({ status: 400 });
    mockOrder.findOne.mockResolvedValueOnce(orderDoc);
    expect(
      (
        await paySvc.completeGatewayPayment({
          orderCode: 'O1',
          cardNumber: '9704198526191432198',
          otp: '123456',
        })
      ).success,
    ).toBe(true);

    // Production guards & extra IPN/checkout error branches
    await expect(
      paySvc.completeGatewayPayment({ orderCode: '' }),
    ).rejects.toMatchObject({ status: 400 });
    mockOrder.findOne.mockResolvedValueOnce(null);
    await expect(
      paySvc.completeGatewayPayment({ orderCode: 'NOPE' }),
    ).rejects.toMatchObject({ status: 404 });

    process.env.NODE_ENV = 'production';
    await expect(
      paySvc.directCheckout(userId, {
        courseId: courseId.toString(),
        paymentMethod: 'DIRECT',
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      paySvc.completeGatewayPayment({ orderCode: 'O1' }),
    ).rejects.toMatchObject({ status: 403 });
    process.env.NODE_ENV = 'test';

    mockVnpay.verifyVNPaySignature.mockReturnValueOnce(true);
    mockOrder.findOne.mockReturnValueOnce(chain(null));
    expect(
      await paySvc.vnpayIpn({ vnp_TxnRef: 'MISS', vnp_SecureHash: 'h' }),
    ).toEqual({ RspCode: '01', Message: 'Order not found' });

    mockVnpay.verifyVNPaySignature.mockReturnValueOnce(true);
    mockOrder.findOne.mockReturnValueOnce(
      chain({ ...orderDoc, status: 'PENDING', amount: 100000 }),
    );
    expect(
      await paySvc.vnpayIpn({
        vnp_TxnRef: 'O1',
        vnp_SecureHash: 'h',
        vnp_Amount: '999',
        vnp_ResponseCode: '00',
      }),
    ).toEqual({ RspCode: '04', Message: 'Invalid amount' });

    mockCourse.findOne.mockReturnValueOnce(
      chain({ _id: courseId, price: 5000, title: 'Cheap' }),
    );
    mockOrder.findOne.mockReturnValueOnce(chain(null));
    await expect(
      paySvc.createPaymentUrl(
        userId,
        { courseId: courseId.toString() },
        '127.0.0.1',
      ),
    ).rejects.toMatchObject({ status: 400 });

    mockCourse.findOne.mockReturnValueOnce(
      chain({ _id: courseId, price: 100000, title: 'TS' }),
    );
    mockOrder.findOne.mockReturnValueOnce(chain(null));
    mockSystemConfig.findOne.mockReturnValueOnce(chain({ valueText: '1000' }));
    mockUser.findOneAndUpdate.mockResolvedValueOnce(null);
    await expect(
      paySvc.directCheckout(userId, {
        courseId: courseId.toString(),
        paymentMethod: 'PURR_POINTS',
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('services/withdrawalService', () => {
  const instId = new mongoose.Types.ObjectId();
  const cId = new mongoose.Types.ObjectId();
  const uId = new mongoose.Types.ObjectId();

  function mockBreakdownData() {
    mockSystemConfig.findOne
      .mockReturnValueOnce(chain({ valueText: '15' }))
      .mockResolvedValueOnce({ valueText: '200000' });
    mockCourse.find.mockReturnValueOnce(
      chain([
        {
          _id: cId,
          title: 'TS',
          price: 1000000,
          sections: [
            { lectures: [{ _id: new mongoose.Types.ObjectId(), title: 'L1' }] },
          ],
        },
      ]),
    );
    mockOrder.find.mockReturnValueOnce(
      chain([
        {
          _id: new mongoose.Types.ObjectId(),
          orderCode: 'O1',
          userId: uId,
          courseId: cId,
          status: 'PAID',
          amount: 1000000,
          createdAt: new Date(Date.now() - 20 * 86400000),
        },
        {
          _id: new mongoose.Types.ObjectId(),
          orderCode: 'O2',
          userId: uId,
          courseId: cId,
          status: 'PAID',
          amount: 500000,
          createdAt: new Date(),
        },
        {
          _id: new mongoose.Types.ObjectId(),
          orderCode: 'O3',
          userId: uId,
          courseId: cId,
          status: 'REFUNDED',
          amount: 200000,
          createdAt: new Date(),
        },
        {
          _id: new mongoose.Types.ObjectId(),
          orderCode: 'O4',
          userId: uId,
          courseId: cId,
          status: 'REFUND_PENDING',
          amount: 200000,
          createdAt: new Date(),
        },
      ]),
    );
    mockUserInteraction.aggregate.mockReturnValueOnce(chain([]));
    mockCertificate.find.mockReturnValueOnce(chain([]));
  }

  it('computes instructor balance, creates withdrawal request, lists admin queue, and approves/rejects', async () => {
    await expect(wSvc.getInstructorBalance(undefined)).rejects.toMatchObject({
      status: 401,
    });
    mockBreakdownData();
    mockWithdrawal.find.mockReturnValueOnce(
      chain([{ amount: 100000, status: 'APPROVED' }]),
    );
    const bal = await wSvc.getInstructorBalance(instId);
    expect(bal.success).toBe(true);
    expect(bal.data.clearedRevenue).toBe(850000);
    expect(bal.data.availableBalance).toBe(750000);

    // Create withdrawal validation
    await expect(
      wSvc.createWithdrawalRequest(undefined, { amount: 100000 }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      wSvc.createWithdrawalRequest(instId, { amount: -1 }),
    ).rejects.toMatchObject({ status: 400 });

    mockSystemConfig.findOne.mockResolvedValueOnce({ valueText: '200000' });
    await expect(
      wSvc.createWithdrawalRequest(instId, { amount: 50000 }),
    ).rejects.toMatchObject({ status: 400 });

    mockSystemConfig.findOne.mockResolvedValueOnce({ valueText: '200000' });
    await expect(
      wSvc.createWithdrawalRequest(instId, {
        amount: 300000,
        paymentMethod: 'BANK_ACCOUNT',
      }),
    ).rejects.toMatchObject({ status: 400 });

    // Create withdrawal success on standalone Mongo
    const conn = mongoose.connection as unknown as {
      db: { admin: () => { command: () => Promise<Record<string, unknown>> } };
    };
    const origDb = conn.db;
    conn.db = { admin: () => ({ command: vi.fn().mockResolvedValue({}) }) };
    mockSystemConfig.findOne
      .mockResolvedValueOnce({ valueText: '200000' })
      .mockReturnValueOnce(chain({ valueText: '15' }));
    mockUser.updateOne.mockResolvedValueOnce({ matchedCount: 1 });
    mockCourse.find.mockReturnValueOnce(
      chain([{ _id: cId, title: 'TS', price: 1000000, sections: [] }]),
    );
    mockOrder.find.mockReturnValueOnce(
      chain([
        {
          _id: new mongoose.Types.ObjectId(),
          orderCode: 'O1',
          userId: uId,
          courseId: cId,
          status: 'PAID',
          amount: 1000000,
          createdAt: new Date(Date.now() - 20 * 86400000),
        },
      ]),
    );
    mockUserInteraction.aggregate.mockReturnValueOnce(chain([]));
    mockCertificate.find.mockReturnValueOnce(chain([]));
    mockWithdrawal.find.mockReturnValueOnce(chain([]));
    const created = await wSvc.createWithdrawalRequest(instId, {
      amount: 300000,
      bankName: 'VCB',
      bankAccount: '1234',
      accountHolder: 'nguyen a',
    });
    expect(created.success).toBe(true);
    conn.db = origDb;

    // Admin list & search
    mockWithdrawal.find.mockReturnValueOnce(
      chain([
        {
          instructorId: { fullName: 'Alice', email: 'a@t.com' },
          bankName: 'VCB',
          bankAccount: '123',
          accountHolder: 'ALICE',
        },
        {
          instructorId: { fullName: 'Bob', email: 'b@t.com' },
          bankName: 'MB',
          bankAccount: '999',
          accountHolder: 'BOB',
        },
      ]),
    );
    const list = await wSvc.getAdminWithdrawals({
      status: 'PENDING',
      search: 'alice',
    });
    expect(list.withdrawals).toHaveLength(1);

    // Admin approve / reject
    await expect(
      wSvc.processAdminWithdrawal(instId, { action: 'BAD' as 'APPROVE' }, 'id'),
    ).rejects.toMatchObject({ status: 400 });
    mockWithdrawal.findById.mockResolvedValueOnce(null);
    await expect(
      wSvc.processAdminWithdrawal(instId, { action: 'APPROVE' }, 'id'),
    ).rejects.toMatchObject({ status: 404 });

    const pendingItem = {
      status: 'PENDING',
      save: vi.fn().mockResolvedValue(undefined),
    };
    mockWithdrawal.findById.mockResolvedValueOnce(pendingItem);
    const approved = await wSvc.processAdminWithdrawal(
      instId,
      { action: 'APPROVE', adminNotes: 'done' },
      'id',
    );
    expect(approved.success).toBe(true);
    expect(pendingItem.status).toBe('APPROVED');

    const pendingReject = {
      status: 'PENDING',
      save: vi.fn().mockResolvedValue(undefined),
    };
    mockWithdrawal.findById.mockResolvedValueOnce(pendingReject);
    await expect(
      wSvc.processAdminWithdrawal(
        instId,
        { action: 'REJECT', rejectionReason: ' ' },
        'id',
      ),
    ).rejects.toMatchObject({ status: 400 });

    mockWithdrawal.findById.mockResolvedValueOnce(pendingReject);
    const rejected = await wSvc.processAdminWithdrawal(
      instId,
      { action: 'REJECT', rejectionReason: 'wrong bank' },
      'id',
    );
    expect(rejected.success).toBe(true);
    expect(pendingReject.status).toBe('REJECTED');

    // Already processed & QR/invalid paymentMethod guards
    mockWithdrawal.findById.mockResolvedValueOnce({ status: 'APPROVED' });
    await expect(
      wSvc.processAdminWithdrawal(instId, { action: 'APPROVE' }, 'id'),
    ).rejects.toMatchObject({ status: 409 });
    mockSystemConfig.findOne.mockResolvedValueOnce({ valueText: '200000' });
    await expect(
      wSvc.createWithdrawalRequest(instId, {
        amount: 300000,
        paymentMethod: 'QR',
      }),
    ).rejects.toMatchObject({ status: 400 });
    mockSystemConfig.findOne.mockResolvedValueOnce({ valueText: '200000' });
    await expect(
      wSvc.createWithdrawalRequest(instId, {
        amount: 300000,
        paymentMethod: 'CASH' as 'QR',
      }),
    ).rejects.toMatchObject({ status: 400 });

    // Replica-set fallback when transaction throws standalone error
    const conn2 = mongoose.connection as unknown as {
      db: { admin: () => { command: () => Promise<Record<string, unknown>> } };
      transaction: (fn: (s: unknown) => Promise<unknown>) => Promise<unknown>;
    };
    const origDb2 = conn2.db;
    const origTx2 = conn2.transaction;
    conn2.db = {
      admin: () => ({ command: vi.fn().mockResolvedValue({ setName: 'rs0' }) }),
    };
    conn2.transaction = vi
      .fn()
      .mockRejectedValueOnce(new Error('Transaction numbers are only allowed'));
    mockSystemConfig.findOne
      .mockResolvedValueOnce({ valueText: '200000' })
      .mockReturnValueOnce(chain({ valueText: '15' }));
    mockUser.updateOne.mockResolvedValueOnce({ matchedCount: 1 });
    mockCourse.find.mockReturnValueOnce(
      chain([{ _id: cId, title: 'TS', price: 1000000, sections: [] }]),
    );
    mockOrder.find.mockReturnValueOnce(
      chain([
        {
          _id: new mongoose.Types.ObjectId(),
          orderCode: 'O1',
          userId: uId,
          courseId: cId,
          status: 'PAID',
          amount: 1000000,
          createdAt: new Date(Date.now() - 20 * 86400000),
        },
      ]),
    );
    mockUserInteraction.aggregate.mockReturnValueOnce(chain([]));
    mockCertificate.find.mockReturnValueOnce(chain([]));
    mockWithdrawal.find.mockReturnValueOnce(chain([]));
    const qrCreated = await wSvc.createWithdrawalRequest(instId, {
      amount: 300000,
      paymentMethod: 'QR',
      qrCodeUrl: 'https://img/qr.png',
    });
    expect(qrCreated.success).toBe(true);
    conn2.db = origDb2;
    conn2.transaction = origTx2;
  });
});
