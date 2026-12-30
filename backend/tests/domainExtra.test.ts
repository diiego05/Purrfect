import { describe, expect, it } from 'vitest';
import {
  Category,
  Certificate,
  User,
  UserAiQuota,
} from '../src/domain/accounts';
import { Coupon, Order, OrderItem, Payment } from '../src/domain/commerce';
import {
  InstructorWallet,
  InstructorWithdrawal,
  RefundRequest,
} from '../src/domain/finance';
import { Course, Enrollment, Lecture, Module } from '../src/domain/learning';

describe('domain/accounts complete', () => {
  it('covers User getters and mutations', () => {
    const now = new Date();
    const user = new User(
      'u1',
      {
        email: 'a@test.com',
        fullName: 'Alice',
        avatarUrl: 'https://img/a.png',
        bio: 'bio',
        phoneNumber: '0123',
        role: 'STUDENT',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
        passwordHash: 'hash1',
      },
      ['cat1'],
    );
    expect(user.email).toBe('a@test.com');
    expect(user.fullName).toBe('Alice');
    expect(user.avatarUrl).toBe('https://img/a.png');
    expect(user.bio).toBe('bio');
    expect(user.phoneNumber).toBe('0123');
    expect(user.role).toBe('STUDENT');
    expect(user.status).toBe('ACTIVE');
    expect(user.createdAt).toBe(now);
    expect(user.updatedAt).toBe(now);
    expect(user.passwordHash).toBe('hash1');
    expect(user.interestedCategoryIds).toEqual(['cat1']);

    user.changePassword('hash2');
    expect(user.passwordHash).toBe('hash2');
    user.updateProfile({ fullName: 'Bob', bio: 'new' });
    expect(user.fullName).toBe('Bob');
    expect(user.bio).toBe('new');
    user.block();
    expect(user.status).toBe('BLOCKED');
    user.unblock();
    expect(user.status).toBe('ACTIVE');
  });

  it('covers Category, Certificate, and UserAiQuota', () => {
    const cat = new Category({ _id: 'c1', name: 'Web', slug: 'web' });
    expect(cat.id).toBe('c1');
    expect(cat.slug).toBe('web');
    expect(cat.categoryName).toBe('Web');
    cat.changeName('  Mobile  ');
    cat.changeSlug('mobile');
    expect(cat.categoryName).toBe('Mobile');
    expect(cat.slug).toBe('mobile');

    const cert = new Certificate(
      'ABC-123',
      new Date(),
      'cid',
      'u1',
      'crs1',
      '/pdf',
    );
    expect(cert.verify(' abc-123 ')).toBe(true);
    expect(cert.verify('nope')).toBe(false);

    const quota = new UserAiQuota('2026-12', 1, 3, 2, 10, 'u1', 'q1');
    expect(quota.getRemainingQuizGeneration()).toBe(2);
    expect(quota.canConsumeQuizGeneration(0)).toBe(false);
    expect(quota.canConsumeQuizGeneration(2)).toBe(true);
    quota.consumeQuizGeneration(2);
    expect(quota.aiQuizGenUsed).toBe(3);
    expect(() => quota.consumeQuizGeneration(1)).toThrow(RangeError);
  });
});

describe('domain/commerce complete', () => {
  it('covers Coupon getters and helpers', () => {
    const from = new Date('2026-01-01');
    const to = new Date('2026-12-31');
    const coupon = new Coupon({
      _id: 'cp1',
      code: 'SAVE10',
      discountType: 'PERCENT',
      discountValue: 10,
      maxDiscountAmount: 50000,
      minOrderAmount: 100000,
      isActive: true,
      usedCount: 0,
      totalUsageLimit: 1,
      validFrom: from,
      validTo: to,
    });
    expect(coupon.id).toBe('cp1');
    expect(coupon.discountType).toBe('PERCENT');
    expect(coupon.discountValue).toBe(10);
    expect(coupon.maxDiscountAmount).toBe(50000);
    expect(coupon.minOrderAmount).toBe(100000);
    expect(coupon.validFrom).toBe(from);
    expect(coupon.validTo).toBe(to);
    expect(Coupon.usageIncrement()).toEqual({ $inc: { usedCount: 1 } });
    coupon.markUsed();
    expect(() => coupon.markUsed()).toThrow(RangeError);
    coupon.deactivate();
    expect(coupon.isActive).toBe(false);
  });

  it('covers Payment, OrderItem, and Order lifecycle', () => {
    const now = new Date();
    const item = new OrderItem(
      'oi1',
      'c1',
      100000,
      now,
      'PENDING',
      undefined,
      20,
    );
    expect(item.platformFee).toBe(20000);
    expect(item.instructorEarnings).toBe(80000);
    item.recognizeRevenue();
    expect(item.revenueStatus).toBe('RECOGNIZED');
    expect(item.revenueRecognizedAt).toBeInstanceOf(Date);
    item.markRefunded();
    expect(item.revenueStatus).toBe('REFUNDED');

    const order = new Order('o1', now, 'PENDING', undefined, 's1');
    expect(() => order.addItem('c1', -5)).toThrow(RangeError);
    order.addItem('c1', 200000);
    expect(order.totalAmount).toBe(200000);
    expect(order.appliedDiscount).toBe(0);

    const failPay = new Payment('p1', 'VNPAY', 200000, 'PENDING');
    expect(() => order.markPaid(failPay)).toThrow();
    order.markFailed(failPay);
    expect(order.paymentStatus).toBe('FAILED');
    expect(failPay.ipnStatus).toBe('FAILED');
    expect(() => order.markFailed()).toThrow();
    order.cancel();
    expect(order.paymentStatus).toBe('CANCELLED');
  });
});

describe('domain/finance complete', () => {
  it('covers RefundRequest, InstructorWithdrawal, and InstructorWallet', () => {
    const now = new Date();
    const req = new RefundRequest(
      {
        _id: 'r1',
        userId: 'u1',
        reason: 'not fit',
        progressAtRequest: 10,
        status: 'DRAFT',
        createdAt: now,
      },
      'oi1',
      { isEligible: false, hasCertificate: true },
    );
    expect(req.id).toBe('r1');
    expect(req.studentId).toBe('u1');
    expect(req.reason).toBe('not fit');
    expect(req.progressAtRequest).toBe(10);
    expect(req.hasCertificate).toBe(true);
    expect(req.requestedAt).toBe(now);
    expect(() => req.submit()).toThrow('Refund not eligible');

    const req2 = new RefundRequest(
      { _id: 'r2', status: 'PENDING', processedBy: 'adm1' },
      'oi2',
      { isEligible: true, hasCertificate: false },
    );
    expect(req2.adminId).toBe('adm1');
    req2.submit();
    expect(() => req2.reject('   ')).toThrow('Missing reason');
    req2.reject('too late');
    expect(req2.rejectReason).toBe('too late');
    expect(req2.processedAt).toBeInstanceOf(Date);
    expect(() => req2.cancel()).toThrow();

    const w = new InstructorWithdrawal({
      _id: 'w1',
      instructorId: 'i1',
      status: 'PENDING',
      amount: 500000,
      bankName: 'VCB',
      bankAccount: '1234',
      accountHolder: 'NGUYEN A',
    });
    expect(w.amount).toBe(500000);
    expect(w.instructorId).toBe('i1');
    expect(w.bankAccountInfo).toBe('VCB - 1234 - NGUYEN A');
    w.approve('https://proof.png');
    expect(w.proofImageUrl).toBe('https://proof.png');
    expect(w.status).toBe('APPROVED');

    const wallet = new InstructorWallet(
      1000000,
      800000,
      [
        { amount: 100000, status: 'PENDING' },
        { amount: 200000, status: 'APPROVED' },
      ],
      'i1',
      now,
    );
    expect(wallet.id).toBe('i1');
    expect(wallet.getAvailableBalance()).toBe(500000);
    expect(wallet.lockBalance(600000)).toBe(false);
    expect(wallet.lockBalance(100000)).toBe(true);
    expect(() => wallet.releaseFrozenBalance(999999)).toThrow(RangeError);
    wallet.completeWithdrawal(100000);
    expect(wallet.totalWithdrawn).toBe(300000);
  });
});

describe('domain/learning complete', () => {
  it('covers Lecture, Module, Course, and Enrollment', () => {
    const lecture = new Lecture('l1', 'm1', 'Intro', 10, 'url1', false, '   ');
    expect(lecture.hasTranscript()).toBe(false);
    lecture.saveTranscript('hello');
    expect(lecture.hasTranscript()).toBe(true);
    lecture.setFreePreview(true);
    expect(lecture.isFreePreview).toBe(true);
    lecture.updateContent('Intro 2', 'url2', 15);
    expect(lecture.title).toBe('Intro 2');
    expect(lecture.duration).toBe(15);

    const mod = new Module('m1', 'Week 1', 0, [lecture]);
    mod.rename('Module 1');
    mod.changeOrder(2);
    expect(mod.title).toBe('Module 1');
    expect(mod.orderIndex).toBe(2);

    const now = new Date();
    const course = new Course({
      _id: 'c1',
      instructorId: 'i1',
      categoryId: 'cat1',
      title: 'TS',
      slug: 'ts',
      price: 200000,
      discountPrice: 150000,
      status: 'DRAFT',
      createdAt: now,
      deletedAt: null,
      isDeleted: false,
      totalStudents: 5,
      averageRating: 4.8,
      sections: [
        { _id: 's1', title: 'S1', lectures: [{ _id: 'l1', title: 'L1' }] },
      ],
    });
    expect(course.id).toBe('c1');
    expect(course.instructorId).toBe('i1');
    expect(course.categoryId).toBe('cat1');
    expect(course.price).toBe(200000);
    expect(course.discountPrice).toBe(150000);
    expect(course.title).toBe('TS');
    expect(course.slug).toBe('ts');
    expect(course.status).toBe('DRAFT');
    expect(course.createdAt).toBe(now);
    expect(course.deletedAt).toBeNull();
    expect(course.isDeleted).toBe(false);
    expect(course.totalStudents).toBe(5);
    expect(course.averageRating).toBe(4.8);
    expect(course.getCurrentPrice()).toBe(150000);
    expect(course.modules).toHaveLength(1);
    course.updateInformation('TS Pro', 'ts-pro', 300000, undefined);
    expect(course.getCurrentPrice()).toBe(300000);
    course.submitForApproval();
    expect(course.status).toBe('PENDING_APPROVAL');
    course.approve();
    expect(course.status).toBe('PUBLISHED');
    course.reject('bad');
    expect(course.status).toBe('REJECTED');
    course.suspend('policy');
    expect(course.status).toBe('DISABLED');

    const enroll = new Enrollment('s1', 'c1', now, 2);
    expect(enroll.id).toBe('s1:c1');
    expect(Enrollment.isAccessible(false, false, true)).toBe(true);
    expect(Enrollment.isAccessible(false, true, true)).toBe(false);
    enroll.updateProgress('l1', true, 'l1', 30);
    expect(enroll.progressPercent).toBe(50);
    expect(enroll.isCompleted()).toBe(false);
    enroll.updateProgress('l1', false);
    expect(enroll.progressPercent).toBe(0);
    expect(enroll.getProgressPercent(0)).toBe(0);
  });
});
