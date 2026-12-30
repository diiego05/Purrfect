import mongoose from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockCourse,
  mockQuizResult,
  mockUser,
  mockProgress,
  mockRecordInteraction,
  mockCartPaymentCtor,
  mockCartPayment,
  mockCartItem,
  mockOrderCtor,
  mockOrder,
  mockCoupon,
  mockUserInteraction,
  mockSystemConfig,
  mockRunPayment,
  mockCouponHolds,
  mockVnpay,
} = vi.hoisted(() => {
  const mockCartPayment = { findOne: vi.fn() };
  const mockCartPaymentCtor = vi.fn(function (
    this: Record<string, unknown>,
    data: Record<string, unknown>,
  ) {
    Object.assign(this, data);
    const sellers: Array<Record<string, unknown>> = [];
    (
      sellers as unknown as { create: (v: unknown) => Record<string, unknown> }
    ).create = (v) => {
      const lines: Array<Record<string, unknown>> = [];
      const origPush = lines.push.bind(lines);
      lines.push = (...items: Array<Record<string, unknown>>) =>
        origPush(
          ...items.map((item) => ({
            ...item,
            toObject: () => ({ ...item }),
          })),
        );
      return {
        ...(v as Record<string, unknown>),
        _id: new mongoose.Types.ObjectId(),
        lines,
      };
    };
    this.sellerOrders = sellers;
    this.save = vi.fn().mockResolvedValue(this);
  });
  Object.assign(mockCartPaymentCtor, mockCartPayment);

  const mockOrder = {
    exists: vi.fn(),
    deleteOne: vi.fn(),
  };
  const mockOrderCtor = vi.fn(function (
    this: Record<string, unknown>,
    data: Record<string, unknown>,
  ) {
    Object.assign(this, data);
    this._id = new mongoose.Types.ObjectId();
    this.save = vi.fn().mockResolvedValue(this);
  });
  Object.assign(mockOrderCtor, mockOrder);

  return {
    mockCourse: {
      findOne: vi.fn(),
      find: vi.fn(),
      distinct: vi.fn(),
      exists: vi.fn(),
      updateOne: vi.fn(),
    },
    mockQuizResult: {
      findOne: vi.fn(),
      create: vi.fn(),
      deleteOne: vi.fn(),
      findOneAndUpdate: vi.fn(),
      find: vi.fn(),
      countDocuments: vi.fn(),
      findById: vi.fn(),
    },
    mockUser: {
      findById: vi.fn(),
      findOneAndUpdate: vi.fn(),
      updateOne: vi.fn(),
    },
    mockProgress: {
      hasValidCourseEnrollment: vi.fn(),
    },
    mockRecordInteraction: vi.fn(),
    mockCartPaymentCtor,
    mockCartPayment,
    mockCartItem: {
      countDocuments: vi.fn(),
      updateMany: vi.fn(),
      findOneAndDelete: vi.fn(),
      updateOne: vi.fn(),
    },
    mockOrderCtor,
    mockOrder,
    mockCoupon: {
      findOne: vi.fn(),
      updateOne: vi.fn(),
    },
    mockUserInteraction: {
      create: vi.fn(),
      deleteOne: vi.fn(),
    },
    mockSystemConfig: {
      findOne: vi.fn(),
    },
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
      hasCouponCapacity: vi.fn(),
      releaseExpiredCouponHolds: vi.fn(),
    },
    mockVnpay: {
      normalizePriceVND: vi.fn((p: number) => p),
      vnpayAmountError: vi.fn((a: number) =>
        a > 0 && a < 10000 ? 'Min 10k' : undefined,
      ),
      createVNPayPaymentUrl: vi.fn(() => 'https://vnpay.test/pay'),
      verifyVNPaySignature: vi.fn(),
    },
  };
});

vi.mock('../src/models/Course', () => ({ Course: mockCourse }));
vi.mock('../src/models/QuizResult', () => ({ QuizResult: mockQuizResult }));
vi.mock('../src/models/User', () => ({ User: mockUser }));
vi.mock('../src/utils/courseProgress', () => mockProgress);
vi.mock('../src/services/courseService', () => ({
  recordCourseInteraction: (...args: unknown[]) =>
    mockRecordInteraction(...args),
}));
vi.mock('../src/models/CartPayment', () => ({ default: mockCartPaymentCtor }));
vi.mock('../src/models/Cart', () => ({ CartItem: mockCartItem }));
vi.mock('../src/models/Order', () => ({
  default: mockOrderCtor,
  Order: mockOrderCtor,
}));
vi.mock('../src/models/Coupon', () => ({ default: mockCoupon }));
vi.mock('../src/models/UserInteraction', () => ({
  UserInteraction: mockUserInteraction,
}));
vi.mock('../src/models/SystemConfig', () => ({ default: mockSystemConfig }));
vi.mock('../src/services/paymentSession', () => ({
  runPayment: mockRunPayment,
}));
vi.mock('../src/services/couponHolds', () => mockCouponHolds);
vi.mock('../src/utils/vnpay', () => mockVnpay);

import * as cartSvc from '../src/services/cartCheckoutService';
import * as quizSvc from '../src/services/quizResultService';

const leanChain = <T>(val: T) => {
  const c = {
    select: vi.fn(() => c),
    sort: vi.fn(() => c),
    skip: vi.fn(() => c),
    limit: vi.fn(() => c),
    session: vi.fn(async () => val),
    lean: vi.fn(async () => val),
  };
  return c;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('services/quizResultService', () => {
  const studentId = new mongoose.Types.ObjectId();
  const instId = new mongoose.Types.ObjectId();
  const courseId = new mongoose.Types.ObjectId().toString();
  const quizId = new mongoose.Types.ObjectId().toString();
  const attemptId = new mongoose.Types.ObjectId().toString();
  const student = {
    _id: studentId,
    role: 'STUDENT',
    fullName: 'Alice',
    email: 'a@t.com',
  } as never;
  const instructor = {
    _id: instId,
    role: 'INSTRUCTOR',
    fullName: 'Bob',
    email: 'b@t.com',
  } as never;

  const courseDoc = {
    title: 'TS Course',
    instructorId: instId,
    sections: [
      {
        isHidden: false,
        lectures: [
          {
            _id: quizId,
            title: 'Quiz 1',
            type: 'QUIZ',
            isHidden: false,
            quizData: {
              title: 'Midterm',
              timeLimitMinutes: 10,
              passingScore: 50,
              maxRetakes: 2,
              questions: [
                {
                  id: 'q1',
                  type: 'MULTIPLE_CHOICE',
                  question: '1+1?',
                  options: ['1', '2'],
                  correctAnswer: 1,
                  points: 5,
                },
                {
                  id: 'q2',
                  type: 'ESSAY',
                  question: 'Explain',
                  points: 5,
                },
              ],
            },
          },
        ],
      },
    ],
  };

  it('starts, resumes, submits, lists history, queries grading queue, and grades quiz', async () => {
    mockProgress.hasValidCourseEnrollment.mockResolvedValueOnce(false);
    await expect(
      quizSvc.startQuiz(student, courseId, quizId),
    ).rejects.toMatchObject({ status: 403 });

    mockProgress.hasValidCourseEnrollment.mockResolvedValue(true);
    mockCourse.findOne.mockReturnValueOnce(leanChain(null));
    await expect(
      quizSvc.startQuiz(student, courseId, quizId),
    ).rejects.toMatchObject({ status: 404 });

    // Resume existing STARTED attempt
    mockCourse.findOne.mockReturnValueOnce(leanChain(courseDoc));
    mockQuizResult.findOne.mockReturnValueOnce({
      sort: vi.fn().mockResolvedValueOnce({
        id: attemptId,
        attempt: 1,
        status: 'STARTED',
        expiresAt: new Date(Date.now() + 180000),
      }),
    });
    const resumed = await quizSvc.startQuiz(student, courseId, quizId);
    expect(resumed.id).toBe(attemptId);
    expect(resumed.remaining).toBeGreaterThan(0);

    // Start new attempt after expired STARTED
    mockCourse.findOne.mockReturnValueOnce(leanChain(courseDoc));
    mockQuizResult.findOne.mockReturnValueOnce({
      sort: vi.fn().mockResolvedValueOnce({
        _id: attemptId,
        attempt: 1,
        status: 'STARTED',
        expiresAt: new Date(Date.now() - 1000),
      }),
    });
    mockQuizResult.deleteOne.mockResolvedValueOnce({});
    mockQuizResult.create.mockResolvedValueOnce({ id: 'new-id' });
    const started = await quizSvc.startQuiz(student, courseId, quizId);
    expect(started.id).toBe('new-id');
    expect(started.attempt).toBe(2);

    // Submit quiz (pending manual essay)
    const activeAttempt = {
      _id: attemptId,
      courseId,
      quizId,
      studentId,
      status: 'STARTED',
      expiresAt: new Date(Date.now() + 60000),
      maxScore: 10,
      passingScore: 50,
      answers: [
        {
          questionId: 'q1',
          type: 'MULTIPLE_CHOICE',
          options: ['1', '2'],
          correctAnswer: 1,
          maxScore: 5,
        },
        { questionId: 'q2', type: 'ESSAY', maxScore: 5 },
      ],
    };
    mockQuizResult.findOne.mockResolvedValueOnce(activeAttempt);
    mockQuizResult.findOneAndUpdate.mockResolvedValueOnce({
      ...activeAttempt,
      status: 'PENDING_GRADING',
      passed: false,
    });
    const submitted = await quizSvc.submitQuiz(student, attemptId, [
      { questionId: 'q1', selectedOptionId: 1 },
      { questionId: 'q2', answerText: 'Because math' },
    ]);
    expect(submitted.status).toBe('PENDING_GRADING');

    // History
    mockQuizResult.find.mockReturnValueOnce(leanChain([{ _id: attemptId }]));
    expect(await quizSvc.history(student, courseId, quizId)).toHaveLength(1);

    // Grading queue
    await expect(
      quizSvc.gradingQueue(student, 'PENDING_GRADING', 1),
    ).rejects.toMatchObject({ status: 403 });
    mockCourse.distinct.mockResolvedValueOnce([courseId]);
    mockQuizResult.find.mockReturnValueOnce(leanChain([{ _id: attemptId }]));
    mockQuizResult.countDocuments.mockResolvedValueOnce(1);
    const q = await quizSvc.gradingQueue(
      instructor,
      'PENDING_GRADING',
      1,
      courseId,
      studentId.toString(),
    );
    expect(q.count).toBe(1);

    // Grade quiz (completes and records progress)
    mockQuizResult.findById.mockResolvedValueOnce({
      _id: attemptId,
      studentId,
      courseId,
      quizId,
      status: 'PENDING_GRADING',
      maxScore: 10,
      passingScore: 50,
      answers: [
        { questionId: 'q1', type: 'MULTIPLE_CHOICE', score: 5, maxScore: 5 },
        { questionId: 'q2', type: 'ESSAY', maxScore: 5 },
      ],
    });
    mockCourse.exists.mockResolvedValueOnce(true);
    mockQuizResult.findOneAndUpdate.mockResolvedValueOnce({
      _id: attemptId,
      studentId,
      courseId,
      quizId,
      status: 'GRADED',
      passed: true,
    });
    mockUser.findById.mockResolvedValueOnce(student);
    mockRecordInteraction.mockResolvedValueOnce(undefined);
    const graded = await quizSvc.gradeQuiz(instructor, attemptId, [
      { questionId: 'q2', score: 4, feedback: 'Well explained' },
    ]);
    expect(graded.status).toBe('GRADED');
    expect(mockRecordInteraction).toHaveBeenCalled();
  });
});

describe('services/cartCheckoutService', () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const instId = new mongoose.Types.ObjectId();
  const c1Id = new mongoose.Types.ObjectId();
  const c2Id = new mongoose.Types.ObjectId();

  it('quotes, checks out with PURR_POINTS and VNPAY, and handles confirmCartPayment', async () => {
    await expect(
      cartSvc.checkoutCart(userId, { courseIds: ['bad'] }, true, '127.0.0.1'),
    ).rejects.toThrow('không hợp lệ');

    const courses = [
      { _id: c1Id, instructorId: instId, price: 100000 },
      { _id: c2Id, instructorId: instId, price: 200000 },
    ];
    const now = new Date();
    const coupon = {
      code: 'SAVE10',
      discountType: 'PERCENT',
      discountValue: 10,
      isActive: true,
      validFrom: new Date(now.getTime() - 10000),
      validTo: new Date(now.getTime() + 10000),
      usedCount: 0,
      totalUsageLimit: 10,
    };

    // Quote
    mockCourse.find.mockReturnValueOnce(leanChain(courses));
    mockCartItem.countDocuments.mockResolvedValueOnce(2);
    mockOrder.exists.mockResolvedValueOnce(false);
    mockCoupon.findOne.mockResolvedValueOnce(coupon);
    mockCouponHolds.hasCouponCapacity.mockResolvedValueOnce(true);
    mockSystemConfig.findOne.mockReturnValueOnce(
      leanChain({ valueText: '1000' }),
    );
    const quote = await cartSvc.checkoutCart(
      userId,
      { courseIds: [c1Id.toString(), c2Id.toString()], couponCode: 'SAVE10' },
      true,
      '127.0.0.1',
    );
    expect(quote.finalAmount).toBe(270000);
    expect(quote.discountAmount).toBe(30000);

    // Checkout with PURR_POINTS (with undo callbacks exercised)
    process.env.__RUN_UNDOS__ = '1';
    mockCourse.find.mockReturnValueOnce(leanChain(courses));
    mockCartItem.countDocuments.mockResolvedValueOnce(2);
    mockOrder.exists.mockResolvedValueOnce(false);
    mockCoupon.findOne.mockResolvedValueOnce(coupon);
    mockCouponHolds.hasCouponCapacity.mockResolvedValueOnce(true);
    mockSystemConfig.findOne.mockReturnValueOnce(
      leanChain({ valueText: '1000' }),
    );
    mockCartItem.updateMany.mockResolvedValueOnce({ modifiedCount: 2 });
    mockOrder.exists.mockResolvedValueOnce(false);
    mockCoupon.updateOne.mockResolvedValueOnce({ modifiedCount: 1 });
    mockUser.findOneAndUpdate.mockResolvedValueOnce({ purrPoints: 500 });
    mockUserInteraction.create.mockResolvedValue([{ _id: 'ui1' }]);
    mockCourse.updateOne.mockResolvedValue({});
    mockCartItem.findOneAndDelete.mockResolvedValue({});
    const payRes = await cartSvc.checkoutCart(
      userId,
      {
        courseIds: [c1Id.toString(), c2Id.toString()],
        couponCode: 'SAVE10',
        paymentMethod: 'PURR_POINTS',
        expectedAmount: 270000,
      },
      false,
      '127.0.0.1',
    );
    delete process.env.__RUN_UNDOS__;
    expect(payRes.success).toBe(true);
    expect(payRes.balance).toBe(500);

    // confirmCartPayment invalid signature
    mockVnpay.verifyVNPaySignature.mockReturnValueOnce(false);
    expect(await cartSvc.confirmCartPayment({ vnp_TxnRef: 'X' })).toMatchObject(
      { code: '97' },
    );

    // confirmCartPayment success & failure
    const conn = mongoose.connection as unknown as {
      transaction: (fn: (s: unknown) => Promise<unknown>) => Promise<unknown>;
    };
    const origTx = conn.transaction;
    conn.transaction = vi.fn(async (fn) => fn({}));

    mockVnpay.verifyVNPaySignature.mockReturnValueOnce(true);
    mockCartPayment.findOne.mockReturnValueOnce(leanChain(null));
    expect(await cartSvc.confirmCartPayment({ vnp_TxnRef: 'X' })).toMatchObject(
      { code: '01' },
    );

    const pendingPayment = {
      _id: new mongoose.Types.ObjectId(),
      orderCode: 'CART1',
      userId,
      amount: 100000,
      status: 'PENDING',
      paymentMethod: 'VNPAY',
      couponCode: 'SAVE10',
      couponReserved: false,
      sellerOrders: [
        {
          _id: new mongoose.Types.ObjectId(),
          lines: [
            {
              courseId: c1Id,
              discountAmount: 10000,
              amount: 100000,
              toObject: () => ({ courseId: c1Id, amount: 100000 }),
            },
          ],
        },
      ],
      save: vi.fn().mockResolvedValue(undefined),
    };
    mockVnpay.verifyVNPaySignature.mockReturnValueOnce(true);
    mockCartPayment.findOne.mockReturnValueOnce(leanChain(pendingPayment));
    const okConfirm = await cartSvc.confirmCartPayment({
      vnp_TxnRef: 'CART1',
      vnp_Amount: '10000000',
      vnp_ResponseCode: '00',
      vnp_TransactionNo: 'TX1',
    });
    expect(okConfirm.code).toBe('00');
    expect(okConfirm.order?.status).toBe('PAID');

    const failPayment = {
      ...pendingPayment,
      status: 'PENDING',
      couponReserved: true,
    };
    mockVnpay.verifyVNPaySignature.mockReturnValueOnce(true);
    mockCartPayment.findOne.mockReturnValueOnce(leanChain(failPayment));
    const failConfirm = await cartSvc.confirmCartPayment({
      vnp_TxnRef: 'CART1',
      vnp_Amount: '10000000',
      vnp_ResponseCode: '24',
    });
    expect(failConfirm.code).toBe('00');
    expect(failConfirm.order?.status).toBe('FAILED');

    // Wrong amount returns 04
    mockVnpay.verifyVNPaySignature.mockReturnValueOnce(true);
    mockCartPayment.findOne.mockReturnValueOnce(
      leanChain({ ...pendingPayment, status: 'PENDING' }),
    );
    expect(
      await cartSvc.confirmCartPayment({
        vnp_TxnRef: 'CART1',
        vnp_Amount: '100',
        vnp_ResponseCode: '00',
      }),
    ).toMatchObject({ code: '04' });

    // Quote & checkout guard errors
    mockCourse.find.mockReturnValueOnce(leanChain([courses[0]]));
    mockCartItem.countDocuments.mockResolvedValueOnce(2);
    await expect(
      cartSvc.checkoutCart(
        userId,
        { courseIds: [c1Id.toString(), c2Id.toString()] },
        true,
        '127.0.0.1',
      ),
    ).rejects.toThrow('Giỏ hàng đã thay đổi');

    mockCourse.find.mockReturnValueOnce(leanChain(courses));
    mockCartItem.countDocuments.mockResolvedValueOnce(2);
    mockOrder.exists.mockResolvedValueOnce(true);
    await expect(
      cartSvc.checkoutCart(
        userId,
        { courseIds: [c1Id.toString(), c2Id.toString()] },
        true,
        '127.0.0.1',
      ),
    ).rejects.toThrow('đã mua');

    // Expected amount mismatch
    mockCourse.find.mockReturnValueOnce(leanChain(courses));
    mockCartItem.countDocuments.mockResolvedValueOnce(2);
    mockOrder.exists.mockResolvedValueOnce(false);
    mockSystemConfig.findOne.mockReturnValueOnce(
      leanChain({ valueText: '1000' }),
    );
    await expect(
      cartSvc.checkoutCart(
        userId,
        {
          courseIds: [c1Id.toString(), c2Id.toString()],
          paymentMethod: 'VNPAY',
          expectedAmount: 1,
        },
        false,
        '127.0.0.1',
      ),
    ).rejects.toThrow('đã thay đổi');

    // VNPAY checkout URL path
    mockCourse.find.mockReturnValueOnce(leanChain(courses));
    mockCartItem.countDocuments.mockResolvedValueOnce(2);
    mockOrder.exists.mockResolvedValueOnce(false);
    mockSystemConfig.findOne.mockReturnValueOnce(
      leanChain({ valueText: '1000' }),
    );
    mockCartItem.updateMany.mockResolvedValueOnce({ modifiedCount: 2 });
    const vnpCart = await cartSvc.checkoutCart(
      userId,
      {
        courseIds: [c1Id.toString(), c2Id.toString()],
        paymentMethod: 'VNPAY',
        expectedAmount: 300000,
      },
      false,
      '127.0.0.1',
    );
    expect(vnpCart.paymentUrl).toBe('https://vnpay.test/pay');

    // Zero-weight allocate
    expect(cartSvc.allocate(100, [0, 0])).toEqual([0, 0]);
    conn.transaction = origTx;
  });
});
