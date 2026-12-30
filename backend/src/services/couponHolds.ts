import Order from '../models/Order';
import CartPayment from '../models/CartPayment';
import { ClientSession } from 'mongoose';
import Coupon from '../models/Coupon';

// Older orders may predate reservations. Honor their signed settlement while
// counting a redemption only if an unreserved slot is still available.
export async function claimLateCoupon(code: string, session: ClientSession) {
  await Coupon.updateOne(
    { code, $expr: { $lt: ['$usedCount', '$totalUsageLimit'] } },
    { $inc: { usedCount: 1 } },
    { session },
  );
}

function expiredHoldFilter(code: string) {
  return {
    couponCode: { $eq: String(code) },
    status: 'PENDING' as const,
    couponReserved: true,
    createdAt: { $lt: new Date(Date.now() - 16 * 60000) },
  };
}

// Quotes are read-only. Checkout reclaims expired reservations atomically.
export async function hasCouponCapacity(coupon: {
  code: string;
  usedCount: number;
  totalUsageLimit: number;
}) {
  if (coupon.usedCount < coupon.totalUsageLimit) return true;
  const filter = expiredHoldFilter(coupon.code);
  const [single, cart] = await Promise.all([
    Order.countDocuments(filter),
    CartPayment.countDocuments(filter),
  ]);
  return Math.max(0, coupon.usedCount - single - cart) < coupon.totalUsageLimit;
}

export async function releaseExpiredCouponHolds(
  code: string,
  session: ClientSession,
) {
  const filter = expiredHoldFilter(code);
  const update = { $set: { couponReserved: false } };
  const single = await Order.updateMany(filter, update, { session });
  const cart = await CartPayment.updateMany(filter, update, { session });
  const count = single.modifiedCount + cart.modifiedCount;
  if (count)
    await Coupon.updateOne(
      { code },
      [
        {
          $set: {
            usedCount: { $max: [0, { $subtract: ['$usedCount', count] }] },
          },
        },
      ],
      { session, updatePipeline: true },
    );
}
