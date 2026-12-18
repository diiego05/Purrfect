import { expect, it } from 'vitest';
import { calculateDiscount } from '../src/utils/discount';
import { createVNPayPaymentUrl } from '../src/utils/vnpay';

it.each([
  [100001, null],
  [100000, 100000],
  [99500, 99500],
  [-1, null],
])(
  'checks fixed discount %s against the payable price',
  (discountValue, expected) => {
    expect(
      calculateDiscount(100000, {
        discountType: 'FIXED_AMOUNT',
        discountValue,
      }),
    ).toBe(expected);
  },
);

it('allows 100%, rejects higher rates and honors the discount cap', () => {
  const coupon = { discountType: 'PERCENT' as const, discountValue: 100 };
  expect(calculateDiscount(100000, coupon)).toBe(100000);
  expect(
    calculateDiscount(100000, { ...coupon, discountValue: 101 }),
  ).toBeNull();
  expect(
    calculateDiscount(100000, { ...coupon, maxDiscountAmount: 20000 }),
  ).toBe(20000);
});

it('keeps the discounted VND balance when generating a payment URL', () => {
  const url = createVNPayPaymentUrl({
    amount: 500,
    orderCode: 'QA',
    orderInfo: 'QA',
    ipAddr: '127.0.0.1',
  });
  expect(new URL(url).searchParams.get('vnp_Amount')).toBe('50000');
});
