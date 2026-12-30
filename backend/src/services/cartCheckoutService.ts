import { runPayment, type Undo } from './paymentSession';
import {
  claimLateCoupon,
  hasCouponCapacity,
  releaseExpiredCouponHolds,
} from './couponHolds';
import mongoose, { ClientSession } from 'mongoose';
import { randomUUID } from 'crypto';
import CartPayment from '../models/CartPayment';
import { CartItem } from '../models/Cart';
import { Course } from '../models/Course';
import Order from '../models/Order';
import Coupon from '../models/Coupon';
import { User } from '../models/User';
import { UserInteraction } from '../models/UserInteraction';
import SystemConfig from '../models/SystemConfig';
import {
  Coupon as DomainCoupon,
  Order as CheckoutOrder,
  Payment as OrderPayment,
} from '../domain/commerce';
import { Course as CourseDomain } from '../domain/learning';
import {
  normalizePriceVND,
  vnpayAmountError,
  createVNPayPaymentUrl,
  verifyVNPaySignature,
} from '../utils/vnpay';

// Largest remainders preserve the exact total across independently refundable lines.
export function allocate(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum) return weights.map(() => 0);
  const shares = weights.map((w) => BigInt(w) * BigInt(total));
  const divisor = BigInt(sum);
  const result = shares.map((s) => Number(s / divisor));
  const ranked = shares
    .map((s, i) => ({ i, remainder: Number(s % divisor) }))
    .sort((a, b) => b.remainder - a.remainder);
  const remaining = total - result.reduce((a, b) => a + b, 0);
  for (const { i } of ranked.slice(0, remaining)) result[i]++;
  return result;
}

export class CheckoutError extends Error {}

async function quote(userId: string, ids: unknown, code?: string) {
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.some(
      (id) => typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id),
    ) ||
    new Set(ids).size !== ids.length
  )
    throw new CheckoutError('Danh sách khóa học không hợp lệ.');
  const courseObjectIds = (ids as string[]).map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const courses = await Course.find({
    _id: { $in: courseObjectIds },
    status: 'PUBLISHED',
  })
    .sort({ _id: 1 })
    .lean();
  const count = await CartItem.countDocuments({
    userId,
    courseId: { $in: courseObjectIds },
  });
  if (count !== ids.length || courses.length !== ids.length)
    throw new CheckoutError('Giỏ hàng đã thay đổi. Vui lòng tải lại.');
  if (
    await Order.exists({
      userId,
      courseId: { $in: courseObjectIds },
      status: { $in: ['PAID', 'REFUND_PENDING', 'REFUNDED'] },
    })
  )
    throw new CheckoutError(
      'Giỏ hàng có khóa đã mua hoặc đã yêu cầu hoàn tiền.',
    );
  const prices = courses.map((c) =>
    normalizePriceVND(new CourseDomain(c).getCurrentPrice()),
  );
  const now = new Date();
  const coupon =
    code &&
    (await Coupon.findOne({
      code: code.trim().toUpperCase(),
      isActive: true,
      validFrom: { $lte: now },
      validTo: { $gte: now },
    }));
  const eligible = courses.map((c, i) =>
    coupon &&
    (!coupon.courseId || coupon.courseId.equals(c._id)) &&
    (!coupon.instructorId || coupon.instructorId.equals(c.instructorId))
      ? prices[i]
      : 0,
  );
  const base = eligible.reduce((a, b) => a + b, 0);
  let discount = 0;
  if (code) {
    const quoteOrder = new CheckoutOrder(
      'quote',
      now,
      'PENDING',
      undefined,
      userId,
    );
    courses.forEach((course, index) =>
      quoteOrder.addItem(String(course._id), prices[index]),
    );
    if (
      !coupon ||
      !base ||
      !quoteOrder.applyCoupon(
        new DomainCoupon(coupon),
        now,
        base,
        await hasCouponCapacity(coupon),
      )
    )
      throw new CheckoutError('Mã giảm giá không áp dụng được cho giỏ hàng.');
    discount = quoteOrder.appliedDiscount;
  }
  const discounts = allocate(discount || 0, eligible);
  const amounts = prices.map((p, i) => p - discounts[i]);
  const total = amounts.reduce((a, b) => a + b, 0);
  const config = await SystemConfig.findOne({
    keyName: 'PURR_POINT_RATE_VND',
  }).lean();
  const rate = Math.max(1, Number(config?.valueText) || 1000);
  return {
    courses,
    prices,
    discounts,
    amounts,
    total,
    rate,
    couponCode: coupon ? coupon.code : undefined,
  };
}

type Payment = InstanceType<typeof CartPayment>;

async function settle(
  payment: Payment,
  session: ClientSession,
  undo?: Undo,
  transactionCode?: string,
) {
  const checkout = new CheckoutOrder(
    payment.orderCode,
    payment.createdAt ?? new Date(),
    payment.status,
    payment.couponCode ?? undefined,
    String(payment.userId),
  );
  for (const seller of payment.sellerOrders) {
    for (const line of seller.lines)
      checkout.addItem(String(line.courseId), line.amount);
  }
  const receipt = new OrderPayment(
    String(payment._id),
    payment.paymentMethod,
    payment.amount,
    payment.status,
  );
  receipt.markPaid(transactionCode || payment.orderCode, new Date());
  checkout.markPaid(receipt);
  payment.transactionCode = receipt.transactionCode;
  payment.paidAt = receipt.paidAt;
  for (const seller of payment.sellerOrders) {
    for (const line of seller.lines) {
      const order = await new Order({
        ...line.toObject(),
        userId: payment.userId,
        sellerOrderId: seller._id,
        orderCode: payment.orderCode + '-' + line.courseId,
        status: 'PAID',
        paymentMethod: payment.paymentMethod,
        couponCode: line.discountAmount ? payment.couponCode : undefined,
      }).save({ session });
      undo?.(() => Order.deleteOne({ _id: order._id }));
      const [interaction] = await UserInteraction.create(
        [
          {
            userId: payment.userId,
            courseId: line.courseId,
            actionType: 'ENROLL',
          },
        ],
        { session },
      );
      undo?.(() => UserInteraction.deleteOne({ _id: interaction._id }));
      await Course.updateOne(
        { _id: line.courseId },
        { $inc: { totalStudents: 1 } },
        { session },
      );
      undo?.(() =>
        Course.updateOne(
          { _id: line.courseId },
          { $inc: { totalStudents: -1 } },
        ),
      );
      const removed = await CartItem.findOneAndDelete(
        { userId: payment.userId, courseId: line.courseId },
        { session },
      );
      if (removed)
        undo?.(() =>
          CartItem.updateOne(
            { userId: payment.userId, courseId: line.courseId },
            {
              $setOnInsert: { userId: payment.userId, courseId: line.courseId },
            },
            { upsert: true },
          ),
        );
    }
  }
  payment.status = checkout.paymentStatus;
  await payment.save({ session });
}

export async function checkoutCart(
  userId: string,
  input: {
    courseIds: string[];
    couponCode?: string;
    paymentMethod?: string;
    expectedAmount?: number;
  },
  quoteOnly: boolean,
  ipAddr: string,
) {
  const { courseIds, couponCode, paymentMethod, expectedAmount } = input;
  const q = await quote(userId, courseIds, couponCode);
  const requiredPoints = Math.ceil(q.total / q.rate);
  const summary = {
    finalAmount: q.total,
    requiredPoints,
    discountAmount: q.discounts.reduce((a, b) => a + b, 0),
  };
  if (quoteOnly) {
    return { success: true, ...summary };
  }
  if (
    expectedAmount !== q.total ||
    (paymentMethod !== 'PURR_POINTS' && paymentMethod !== 'VNPAY')
  )
    throw new CheckoutError(
      'Thông tin thanh toán đã thay đổi. Vui lòng kiểm tra lại.',
    );
  const minimumError = paymentMethod === 'VNPAY' && vnpayAmountError(q.total);
  if (minimumError) throw new CheckoutError(minimumError);
  const payment = new CartPayment({
    orderCode: 'CART' + randomUUID().replace(/-/g, ''),
    userId,
    amount: q.total,
    status: 'PENDING',
    paymentMethod: q.total ? paymentMethod : 'FREE',
    couponCode: q.couponCode,
    couponReserved: Boolean(q.couponCode),
  });
  const points = allocate(requiredPoints, q.amounts);
  q.courses.forEach((course, i) => {
    let seller = payment.sellerOrders.find(
      (s) => String(s.instructorId) === String(course.instructorId),
    );
    if (!seller) {
      seller = payment.sellerOrders.create({
        instructorId: course.instructorId,
        amount: 0,
      });
      payment.sellerOrders.push(seller);
      seller = payment.sellerOrders[payment.sellerOrders.length - 1];
    }
    seller.amount += q.amounts[i];
    seller.lines.push({
      courseId: course._id,
      originalAmount: q.prices[i],
      discountAmount: q.discounts[i],
      amount: q.amounts[i],
      refundPoints:
        paymentMethod === 'PURR_POINTS'
          ? points[i]
          : Math.floor(q.amounts[i] / q.rate),
    });
  });
  const paymentUrl =
    payment.paymentMethod === 'VNPAY'
      ? createVNPayPaymentUrl({
          orderCode: payment.orderCode,
          amount: q.total,
          orderInfo: 'Thanh toan gio hang',
          ipAddr: ipAddr,
        })
      : undefined;
  let balance: number | undefined;
  const pointsUser = paymentMethod === 'PURR_POINTS' ? userId : undefined;
  await runPayment(
    !!pointsUser,
    async (session, undo) => {
      // Claim every cart item together. Concurrent submissions must observe the same claim.
      const claimed = await CartItem.updateMany(
        {
          userId,
          courseId: { $in: courseIds },
          $or: [
            { reservedUntil: null },
            { reservedUntil: { $lte: new Date() } },
          ],
        },
        {
          $set: {
            reservationCode: payment.orderCode,
            reservedUntil: new Date(Date.now() + 16 * 60000),
          },
        },
        { session },
      );
      undo(() =>
        CartItem.updateMany(
          { userId, reservationCode: payment.orderCode },
          { $unset: { reservedUntil: 1, reservationCode: 1 } },
        ),
      );
      if (claimed.modifiedCount !== courseIds.length)
        throw new CheckoutError('Giỏ hàng đang có giao dịch chờ xử lý.');
      if (
        !session.inTransaction() &&
        (await Order.exists({
          userId,
          courseId: { $in: courseIds },
          status: { $in: ['PAID', 'REFUND_PENDING', 'REFUNDED'] },
        }))
      )
        throw new CheckoutError('Khóa học đã được mua.');
      if (payment.couponCode) {
        await releaseExpiredCouponHolds(payment.couponCode, session);
        const used = await Coupon.updateOne(
          {
            code: payment.couponCode,
            isActive: true,
            validFrom: { $lte: new Date() },
            validTo: { $gte: new Date() },
            $expr: { $lt: ['$usedCount', '$totalUsageLimit'] },
          },
          DomainCoupon.usageIncrement(),
          { session },
        );
        if (!used.modifiedCount)
          throw new CheckoutError('Mã giảm giá đã hết lượt.');
        undo(() =>
          Coupon.updateOne(
            { code: payment.couponCode, usedCount: { $gt: 0 } },
            { $inc: { usedCount: -1 } },
          ),
        );
      }
      if (payment.paymentMethod === 'PURR_POINTS') {
        const user = await User.findOneAndUpdate(
          { _id: userId, purrPoints: { $gte: requiredPoints } },
          { $inc: { purrPoints: -requiredPoints } },
          { returnDocument: 'after', session },
        );
        if (!user) throw new CheckoutError('Không đủ PurrPoint.');
        balance = user.purrPoints;
        undo(() =>
          User.updateOne(
            { _id: userId },
            { $inc: { purrPoints: requiredPoints } },
          ),
        );
      }
      if (paymentUrl) await payment.save({ session });
      else await settle(payment, session, undo);
    },
    pointsUser,
  );
  return { success: true, paymentUrl, balance, ...summary };
}
export async function confirmCartPayment(
  params: Record<string, string>,
): Promise<{
  code: string;
  message: string;
  order?: { orderCode: string; amount: number; status: string };
}> {
  if (!verifyVNPaySignature({ ...params }))
    return { code: '97', message: 'Chữ ký không hợp lệ.' };
  return mongoose.connection.transaction(async (session) => {
    const payment = await CartPayment.findOne({
      orderCode: params.vnp_TxnRef,
    }).session(session);
    if (!payment) return { code: '01', message: 'Không tìm thấy giao dịch.' };
    if (
      !params.vnp_ResponseCode ||
      Number(params.vnp_Amount) !== payment.amount * 100
    )
      return { code: '04', message: 'Sai số tiền.' };
    const success =
      params.vnp_ResponseCode === '00' &&
      (!params.vnp_TransactionStatus || params.vnp_TransactionStatus === '00');
    if (payment.status === 'PENDING') {
      if (success) {
        if (payment.couponCode && !payment.couponReserved)
          await claimLateCoupon(payment.couponCode, session);
        await settle(payment, session, undefined, params.vnp_TransactionNo);
      } else {
        payment.status = 'FAILED';
        await payment.save({ session });
        await CartItem.updateMany(
          {
            userId: payment.userId,
            courseId: {
              $in: payment.sellerOrders.flatMap((s) =>
                s.lines.map((l) => l.courseId),
              ),
            },
            reservationCode: payment.orderCode,
          },
          { $unset: { reservedUntil: 1, reservationCode: 1 } },
          { session },
        );
        if (payment.couponCode && payment.couponReserved)
          await Coupon.updateOne(
            { code: payment.couponCode },
            { $inc: { usedCount: -1 } },
            { session },
          );
      }
    }
    return {
      code: '00',
      message:
        payment.status === 'PAID'
          ? 'Thanh toán thành công.'
          : 'Giao dịch thất bại.',
      order: {
        orderCode: payment.orderCode,
        amount: payment.amount,
        status: payment.status,
      },
    };
  });
}
