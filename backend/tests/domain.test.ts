import { it, expect } from 'vitest';
import { Order, Payment } from '../src/domain/commerce';
import { InstructorWallet, RefundRequest } from '../src/domain/finance';
import { Enrollment } from '../src/domain/learning';
import { UserAiQuota } from '../src/domain/accounts';
it('settles an order only once for the exact total', () => {
  const order = new Order('a', new Date(), 'PENDING');
  order.addItem('one', 20);
  order.addItem('two', 30);
  expect(() =>
    order.markPaid(new Payment('bad', 'VNPAY', 49, 'PAID')),
  ).toThrow();
  const payment = new Payment('ok', 'VNPAY', 50, 'PENDING');
  expect(() => order.markPaid(payment)).toThrow();
  payment.markPaid('txn', new Date());
  order.markPaid(payment);
  expect(order.paymentStatus).toBe('PAID');
  expect(() => order.markPaid(payment)).toThrow();
});
it('excludes reserved, withdrawn and uncleared revenue', () => {
  const wallet = new InstructorWallet(100, 80, [
    { amount: 20, status: 'PENDING' },
    { amount: 10, status: 'APPROVED' },
  ]);
  expect(wallet.availableBalance).toBe(50);
  expect(wallet.lockBalance(51)).toBe(false);
  wallet.completeWithdrawal(20);
  expect(wallet.availableBalance).toBe(50);
});
it('prevents conflicting refund decisions', () => {
  const request = new RefundRequest({ status: 'PENDING' }, 'line');
  request.reject('reason');
  expect(() => request.approve()).toThrow();
});
it('preserves enrollment precedence and replay semantics', () => {
  expect(Enrollment.isAccessible(false, true, true)).toBe(false);
  expect(Enrollment.isAccessible(true, true, false)).toBe(true);
  const e = new Enrollment('student', 'course');
  e.updateProgress('a', true);
  e.updateProgress('a', true);
  expect(e.getProgressPercent(2)).toBe(50);
  e.updateProgress('a', false);
  expect(e.getProgressPercent(2)).toBe(0);
});
it('bounds generation usage', () => {
  const quota = new UserAiQuota('2026-12', 4, 5);
  quota.consumeQuizGeneration(1);
  expect(() => quota.consumeQuizGeneration(1)).toThrow();
});
