import { expect, it } from 'vitest';
import { User, Certificate } from '../src/domain/accounts';
import { Course, Enrollment } from '../src/domain/learning';
import { Order, Coupon } from '../src/domain/commerce';
import { RefundRequest, InstructorWithdrawal } from '../src/domain/finance';

it('updates the original account only for approved profile fields and never serializes hashes', () => {
  const data = {
    fullName: 'One',
    passwordHash: 'old',
    role: 'STUDENT' as const,
  };
  const account = new User('1', data);
  const input = { fullName: 'Two', role: 'ADMIN', passwordHash: 'not allowed' };
  account.updateProfile(input);
  expect(data).toEqual({
    fullName: 'Two',
    passwordHash: 'old',
    role: 'STUDENT',
  });
  account.changePassword('new-hash');
  expect(data.passwordHash).toBe('new-hash');
  expect(JSON.stringify(account)).not.toContain('new-hash');
});
it('keeps lecture, module and certificate links without changing the stored shape', () => {
  const data = {
    price: 100,
    title: 'Original',
    slug: 'old',
    sections: [
      {
        _id: 'm',
        lectures: [
          { _id: 'l', type: 'QUIZ', quizData: { title: 'Q', questions: [] } },
        ],
      },
    ],
  };
  const course = new Course(data);
  course.updateInformation('New', undefined, 200, 150);
  expect(data.slug).toBe('old');
  expect(course.getCurrentPrice()).toBe(150);
  const lecture = course.modules[0].lectures[0];
  expect(lecture.moduleId).toBe('m');
  expect(lecture.quiz?.title).toBe('Q');
  const cert = new Certificate('ABC', new Date(), 'cert', 's', 'c');
  const enrollment = new Enrollment('s', 'c', new Date(), 1, cert);
  enrollment.updateProgress('0-0', true, 'l', 37);
  expect(enrollment.progress.get('0-0')?.lastWatchedSecond).toBe(37);
  expect(enrollment.progressPercent).toBe(100);
  expect(enrollment.certificate?.verify(' abc ')).toBe(true);
});
it('applies a coupon once to the eligible amount, respecting expired reservations', () => {
  const now = new Date(100);
  const coupon = new Coupon({
    code: 'A',
    isActive: true,
    discountType: 'PERCENT',
    discountValue: 20,
    minOrderAmount: 50,
    usedCount: 1,
    totalUsageLimit: 1,
    validFrom: now,
    validTo: now,
  });
  const order = new Order('a', now, 'PENDING');
  order.addItem('x', 50);
  order.addItem('y', 200);
  expect(order.applyCoupon(coupon, now, 50)).toBe(false);
  expect(order.applyCoupon(coupon, now, 49, true)).toBe(false);
  expect(order.applyCoupon(coupon, new Date(101), 50, true)).toBe(false);
  expect(order.applyCoupon(coupon, now, 50, true)).toBe(true);
  expect(order.totalAmount).toBe(240);
  expect(order.applyCoupon(coupon, now, 50, true)).toBe(false);
  expect(coupon.usedCount).toBe(1);
  coupon.deactivate();
  expect(coupon.isApplicable(100, now, true)).toBe(false);
});
it('does not reopen completed requests or bypass refund eligibility', () => {
  const denied = new RefundRequest({ status: 'DRAFT' }, 'x', {
    isEligible: false,
    hasCertificate: true,
  });
  expect(() => denied.submit()).toThrow();
  const accepted = new RefundRequest({ status: 'DRAFT' }, 'x', {
    isEligible: true,
    hasCertificate: false,
  });
  accepted.submit();
  accepted.approve();
  expect(accepted.status).toBe('APPROVED');
  expect(() => accepted.submit()).toThrow();
  const withdrawal = new InstructorWithdrawal({
    status: 'PENDING',
    amount: 10,
  });
  withdrawal.submit();
  withdrawal.approve();
  expect(withdrawal.proofImageUrl).toBeUndefined();
  expect(() => withdrawal.submit()).toThrow();
});
