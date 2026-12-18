import type { DiscountType } from '../models/Coupon';

export const discountError =
  'Mức giảm không hợp lệ hoặc vượt quá số tiền cần thanh toán.';

export function calculateDiscount(
  price: number,
  coupon: {
    discountType: DiscountType;
    discountValue: number;
    maxDiscountAmount?: number | null;
  },
): number | null {
  const { discountValue, discountType, maxDiscountAmount } = coupon;
  if (
    !Number.isSafeInteger(price) ||
    price < 0 ||
    !Number.isFinite(discountValue) ||
    discountValue <= 0
  )
    return null;
  let amount = discountValue;
  if (discountType === 'PERCENT') {
    if (discountValue > 100) return null;
    amount = (price * discountValue) / 100;
    if (maxDiscountAmount && maxDiscountAmount > 0) {
      amount = Math.min(amount, maxDiscountAmount);
    }
  }
  return amount > price ? null : Math.round(amount);
}
