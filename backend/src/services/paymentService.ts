import {
  Coupon as DomainCoupon,
  Order as CheckoutOrder,
  Payment,
} from '../domain/commerce';
import { runPayment, type Undo } from './paymentSession';
import { allowedBrowserOrigin } from '../config/origins';
import { claimLateCoupon, releaseExpiredCouponHolds } from './couponHolds';
import { ServiceError } from '../utils/ServiceError';
import { discountError } from '../utils/discount';
import mongoose from 'mongoose';
import crypto from 'crypto';
import Order from '../models/Order';
import { Course } from '../models/Course';
import Coupon from '../models/Coupon';
import { UserInteraction } from '../models/UserInteraction';
import { User } from '../models/User';
import SystemConfig from '../models/SystemConfig';
import {
  createVNPayPaymentUrl,
  verifyVNPaySignature,
  getVNPayResponseMessage,
  formatVNPayDate,
  sortObject,
  buildQueryString,
  normalizePriceVND,
  vnpayAmountError,
} from '../utils/vnpay';

type Purchase = {
  courseId: string;
  couponCode?: string;
  bankCode?: string;
  paymentMethod?: string;
};

export async function pointWallet(userId: string) {
  const [user, config] = await Promise.all([
    User.findById(userId).select('purrPoints').orFail(),
    SystemConfig.findOne({ keyName: 'PURR_POINT_RATE_VND' }),
  ]);
  return {
    balance: user.purrPoints ?? 0,
    rate: Math.max(1, Number(config?.valueText) || 1000),
  };
}

function paymentError(message: string, status = 400) {
  return new ServiceError(status, { success: false, message });
}

async function grantAccess(
  order: InstanceType<typeof Order>,
  session: mongoose.ClientSession,
  undo?: Undo,
) {
  const [interaction] = await UserInteraction.create(
    [{ userId: order.userId, courseId: order.courseId, actionType: 'ENROLL' }],
    { session },
  );
  undo?.(() => UserInteraction.deleteOne({ _id: interaction._id }));
  await Course.updateOne(
    { _id: order.courseId },
    { $inc: { totalStudents: 1 } },
    { session },
  );
}

async function checkout(
  userId: string | undefined,
  input: Purchase,
  gateway?: { ipAddr: string; origin?: string },
) {
  if (!userId)
    throw paymentError('Vui lòng đăng nhập để thanh toán khóa học.', 401);
  if (!input.courseId)
    throw paymentError('Thiếu thông tin khóa học (courseId).');
  const production = process.env.NODE_ENV === 'production';
  const simulated = ['DIRECT', 'BANK_TRANSFER', 'MOCK'].includes(
    input.paymentMethod || '',
  );
  if (
    production &&
    (simulated ||
      (!gateway &&
        !['FREE', 'PURR_POINTS'].includes(input.paymentMethod || '')))
  )
    throw paymentError('Phương thức mô phỏng đã bị vô hiệu hóa.', 403);
  const points = !gateway && input.paymentMethod === 'PURR_POINTS';
  const sandboxEligible = gateway
    ? !simulated
    : input.paymentMethod === 'FREE' || points;
  return runPayment(
    sandboxEligible,
    async (session, undo) => {
      const course = await Course.findOne(
        mongoose.isObjectIdOrHexString(input.courseId)
          ? { _id: input.courseId }
          : { slug: input.courseId },
      ).session(session);
      if (!course) throw paymentError('Không tìm thấy khóa học này.', 404);
      const existing = await Order.findOne({
        userId,
        courseId: course._id,
        status: 'PAID',
      }).session(session);
      if (existing) {
        if (gateway)
          throw new ServiceError(400, {
            message: 'Bạn đã đăng ký khóa học này trước đó rồi.',
            isEnrolled: true,
          });
        const user = await User.findById(userId)
          .select('purrPoints')
          .session(session);
        return {
          success: true,
          isEnrolled: true,
          message: 'Bạn đã đăng ký khóa học này trước đó rồi.',
          order: existing,
          balance: user?.purrPoints,
        };
      }
      const originalAmount = normalizePriceVND(
        course.discountPrice &&
          course.discountPrice > 0 &&
          course.discountPrice < course.price
          ? course.discountPrice
          : course.price,
      );
      const code = input.couponCode?.trim().toUpperCase();
      let discountAmount = 0;
      if (code) {
        const now = new Date();

        await releaseExpiredCouponHolds(code, session);
        const coupon = await Coupon.findOneAndUpdate(
          {
            code,
            isActive: true,
            validFrom: { $lte: now },
            validTo: { $gte: now },
            minOrderAmount: { $lte: originalAmount },
            $and: [
              { $or: [{ courseId: null }, { courseId: course._id }] },
              {
                $or: [
                  { instructorId: null },
                  { instructorId: course.instructorId },
                ],
              },
            ],
            $expr: { $lt: ['$usedCount', '$totalUsageLimit'] },
          },
          DomainCoupon.usageIncrement(),
          { session },
        );
        if (!coupon)
          throw paymentError(
            'Mã giảm giá không còn áp dụng được cho khóa học này.',
          );
        undo(() =>
          Coupon.updateOne(
            { code, usedCount: { $gt: 0 } },
            { $inc: { usedCount: -1 } },
          ),
        );
        const discount = new DomainCoupon(coupon).calculateDiscount(
          originalAmount,
        );
        if (discount === null) throw paymentError(discountError);
        discountAmount = discount;
      }
      const amount = originalAmount - discountAmount;
      if (!gateway && input.paymentMethod === 'FREE' && amount > 0)
        throw paymentError('Khóa học này cần thanh toán.');
      const pending = amount > 0 && !!gateway && !simulated;
      const minimumError = pending && vnpayAmountError(amount);
      if (minimumError) throw paymentError(minimumError);
      if (production && amount > 0 && !points && !pending)
        throw paymentError('Thanh toán này cần xác nhận từ VNPAY.', 403);
      const config = await SystemConfig.findOne({
        keyName: 'PURR_POINT_RATE_VND',
      }).session(session);
      const rate = Math.max(1, Number(config?.valueText) || 1000);
      const refundPoints = points
        ? Math.ceil(amount / rate)
        : Math.floor(amount / rate);
      let balance: number | undefined;
      if (points && amount > 0) {
        const user = await User.findOneAndUpdate(
          { _id: userId, purrPoints: { $gte: refundPoints } },
          { $inc: { purrPoints: -refundPoints } },
          { session, returnDocument: 'after' },
        );
        if (!user)
          throw paymentError(
            `Không đủ PurrPoint. Cần ${refundPoints.toLocaleString('vi-VN')} điểm.`,
          );
        balance = user.purrPoints;
        undo(() =>
          User.updateOne(
            { _id: userId },
            { $inc: { purrPoints: refundPoints } },
          ),
        );
      }
      const orderCode = 'PURR' + crypto.randomUUID().replace(/-/g, '');
      const order = new Order({
        orderCode,
        userId,
        courseId: course._id,
        originalAmount,
        discountAmount,
        amount,
        refundPoints,
        couponCode: code,
        couponReserved: !!code && pending,
        status: pending ? 'PENDING' : 'PAID',
        paymentMethod: !amount
          ? 'FREE'
          : pending
            ? 'VNPAY'
            : points
              ? 'PURR_POINTS'
              : input.paymentMethod === 'BANK_TRANSFER'
                ? 'BANK_TRANSFER'
                : 'DIRECT',
      });
      if (pending && gateway) {
        let returnUrl: string | undefined;
        if (
          gateway.origin &&
          URL.canParse(gateway.origin) &&
          allowedBrowserOrigin(new URL(gateway.origin).origin)
        )
          returnUrl = new URL('/payment/vnpay-return', gateway.origin).href;
        const paymentUrl = createVNPayPaymentUrl({
          orderCode,
          amount,
          orderInfo: 'Thanh toan khoa hoc ' + course.title,
          ipAddr: gateway.ipAddr,
          bankCode: input.bankCode,
          returnUrl,
        });
        await order.save({ session });

        return {
          success: true,
          isFree: false,
          paymentUrl,
          orderCode,
          finalAmount: amount,
        };
      }
      await order.save({ session });
      undo(() => Order.deleteOne({ _id: order._id }));
      await grantAccess(order, session, undo);
      return {
        success: true,
        isEnrolled: true,
        isFree: !amount,
        isFreeOrder: !amount,
        isDirect: !!amount,
        order,
        orderCode,
        finalAmount: amount,
        balance,
        message: 'Thanh toán và đăng ký khóa học thành công!',
      };
    },
    points ? userId : undefined,
  );
}

export function createPaymentUrl(
  userId: string | undefined,
  input: Purchase,
  ipAddr: string,
  requestOrigin?: string,
) {
  return checkout(userId, input, { ipAddr, origin: requestOrigin });
}
export function directCheckout(userId: string | undefined, input: Purchase) {
  return checkout(userId, input);
}

async function confirmPayment(params: Record<string, string>) {
  if (
    !params.vnp_TxnRef ||
    !params.vnp_SecureHash ||
    !verifyVNPaySignature(params)
  )
    throw paymentError('Chữ ký không hợp lệ.');
  return runPayment(true, async (session) => {
    let order = await Order.findOne({
      orderCode: params.vnp_TxnRef,
      paymentMethod: 'VNPAY',
    }).session(session);
    if (!order) throw paymentError('Không tìm thấy giao dịch.', 404);
    if (
      !params.vnp_ResponseCode ||
      Number(params.vnp_Amount) !== order.amount * 100
    )
      throw paymentError('Thông tin giao dịch không hợp lệ.', 422);
    const alreadyConfirmed = order.status !== 'PENDING';
    if (!alreadyConfirmed) {
      const success =
        params.vnp_ResponseCode === '00' &&
        (!params.vnp_TransactionStatus ||
          params.vnp_TransactionStatus === '00');
      const checkout = new CheckoutOrder(
        order.orderCode,
        order.createdAt,
        order.status,
        order.couponCode,
        String(order.userId),
      );
      checkout.addItem(String(order.courseId), order.amount);
      const receipt = new Payment(
        String(order._id),
        order.paymentMethod,
        order.amount,
        order.status,
      );
      if (success) {
        receipt.markPaid(
          params.vnp_TransactionNo || order.orderCode,
          new Date(),
        );
        checkout.markPaid(receipt);
      } else checkout.markFailed(receipt);
      const confirmedStatus =
        checkout.paymentStatus === 'PAID' ? 'PAID' : 'FAILED';
      const vnpayDetails = {
        transactionNo: params.vnp_TransactionNo,
        bankCode: params.vnp_BankCode,
        bankTranNo: params.vnp_BankTranNo,
        cardType: params.vnp_CardType,
        payDate: params.vnp_PayDate,
        responseCode: params.vnp_ResponseCode,
        txnRef: params.vnp_TxnRef,
      };
      // IPN and browser return may arrive together. Only the winner grants access.
      const previous = await Order.findOneAndUpdate(
        { _id: order._id, status: 'PENDING' },
        {
          $set: {
            status: confirmedStatus,
            couponReserved: false,
            vnpayDetails,
          },
        },
        { session, returnDocument: 'before' },
      );
      if (!previous) {
        const confirmed = await Order.findById(order._id)
          .session(session)
          .populate('courseId')
          .orFail();
        return { order: confirmed, alreadyConfirmed: true };
      }
      order = previous;
      order.status = confirmedStatus;
      order.vnpayDetails = vnpayDetails;
      if (success) {
        if (order.couponCode && !order.couponReserved)
          await claimLateCoupon(order.couponCode, session);
        await grantAccess(order, session);
      } else if (order.couponCode && order.couponReserved) {
        await Coupon.updateOne(
          { code: order.couponCode, usedCount: { $gt: 0 } },
          { $inc: { usedCount: -1 } },
          { session },
        );
      }
      order.couponReserved = false;
    }
    await order.populate('courseId');
    return { order, alreadyConfirmed };
  });
}

export async function vnpayReturn(params: Record<string, string>) {
  const { order } = await confirmPayment(params);
  return {
    success: order.status === 'PAID',
    message:
      order.status === 'PAID'
        ? 'Thanh toán khóa học thành công!'
        : getVNPayResponseMessage(params.vnp_ResponseCode),
    order,
  };
}
export async function vnpayIpn(params: Record<string, string>) {
  try {
    const { alreadyConfirmed } = await confirmPayment(params);
    return alreadyConfirmed
      ? { RspCode: '02', Message: 'Order already confirmed' }
      : { RspCode: '00', Message: 'Confirm Success' };
  } catch (e) {
    if (!(e instanceof ServiceError)) throw e;
    if (e.status === 404) return { RspCode: '01', Message: 'Order not found' };
    if (e.status === 422) return { RspCode: '04', Message: 'Invalid amount' };
    return { RspCode: '97', Message: 'Checksum failed' };
  }
}

export async function checkEnrollment(
  userId: string | undefined,
  rawCourseId: string | string[],
) {
  const courseId = Array.isArray(rawCourseId) ? rawCourseId[0] : rawCourseId;

  if (!userId || !courseId) {
    return { isEnrolled: false };
  }

  let targetCourseId = String(courseId);
  if (!mongoose.Types.ObjectId.isValid(targetCourseId)) {
    const c = await Course.findOne({ slug: targetCourseId }).select('_id');
    if (c) targetCourseId = c._id.toString();
  }

  // Quyền học phải dựa trên đơn hàng mới nhất. Nếu học viên từng hoàn tiền
  // một đơn cũ rồi mua lại bằng tiền hoặc PurrPoint, đơn PAID mới phải được
  // ưu tiên thay vì bị đơn REFUNDED cũ khóa quyền học.
  const latestOrder = await Order.findOne({
    userId,
    courseId: targetCourseId,
  }).sort({ createdAt: -1 });

  if (
    latestOrder &&
    ['REFUND_PENDING', 'REFUNDED'].includes(latestOrder.status)
  ) {
    return {
      isEnrolled: false,
      refundStatus: latestOrder.status,
      message:
        latestOrder.status === 'REFUND_PENDING'
          ? 'Quyền truy cập phòng học tạm thời bị khóa do đơn hàng đang chờ xét duyệt hoàn tiền.'
          : 'Đơn hàng này đã được hoàn tiền.',
    };
  }

  if (latestOrder?.status === 'PAID') {
    return { isEnrolled: true, order: latestOrder };
  }

  // Kiểm tra tương tác ENROLL dự phòng
  const enrollInteraction = await UserInteraction.findOne({
    userId,
    courseId: targetCourseId,
    actionType: 'ENROLL',
  });

  return { isEnrolled: Boolean(enrollInteraction) };
}

export async function getMyOrders(userId: string | undefined) {
  if (!userId) {
    throw new ServiceError(401, { message: 'Vui lòng đăng nhập.' });
  }

  const orders = await Order.find({ userId })
    .populate('courseId', 'title slug thumbnailUrl price')
    .sort({ createdAt: -1 });

  return { orders };
}

export async function getGatewayOrderInfo(rawOrderCode: string | string[]) {
  const orderCode = Array.isArray(rawOrderCode)
    ? rawOrderCode[0]
    : rawOrderCode;
  if (!orderCode) {
    throw new ServiceError(400, {
      success: false,
      message: 'Thiếu mã đơn hàng.',
    });
  }
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(orderCode)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã đơn hàng không hợp lệ.',
    });
  }

  const order = await Order.findOne({ orderCode }).populate(
    'courseId',
    'title slug thumbnailUrl price discountPrice',
  );
  if (!order) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy đơn hàng.',
    });
  }

  return {
    success: true,
    order: {
      orderCode: order.orderCode,
      amount: order.amount,
      status: order.status,
      course: order.courseId,
      createdAt: order.createdAt,
    },
  };
}

export async function completeGatewayPayment(input: {
  orderCode: string;
  cardNumber?: string;
  otp?: string;
}) {
  if (process.env.NODE_ENV === 'production')
    throw paymentError('Cổng mô phỏng đã bị vô hiệu hóa.', 403);
  const { orderCode, cardNumber, otp } = input;

  if (!orderCode) {
    throw new ServiceError(400, {
      success: false,
      message: 'Thiếu mã đơn hàng.',
    });
  }
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(orderCode)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã đơn hàng không hợp lệ.',
    });
  }

  const order = await Order.findOne({ orderCode });
  if (!order) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy đơn hàng.',
    });
  }

  // Kiểm tra thông tin thẻ test NCB Sandbox
  const cleanNum = (cardNumber || '').replace(/\s+/g, '');
  if (cleanNum && cleanNum !== '9704198526191432198') {
    throw new ServiceError(400, {
      success: false,
      message:
        'Số thẻ không đúng. Vui lòng sử dụng thẻ test NCB: 9704198526191432198',
    });
  }

  if (otp && otp.trim() !== '123456') {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã OTP không đúng. Mã OTP test VNPAY Sandbox là: 123456',
    });
  }

  const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
  const returnUrl =
    process.env.VNPAY_RETURN_URL || `${clientUrl}/payment/vnpay-return`;
  const tmnCode = process.env.VNPAY_TMN_CODE || 'CGXZLS0Z';
  const hashSecret =
    process.env.VNPAY_HASH_SECRET || 'XNBCJFAKAZQSGTARRLGCHVZWCIOIGSHN';

  const now = new Date();
  const createDate = formatVNPayDate(now);
  const vnpAmount = Math.round(order.amount * 100);

  const vnpParams: Record<string, string | number> = {
    vnp_Amount: vnpAmount,
    vnp_BankCode: 'NCB',
    vnp_BankTranNo: `VNP${Date.now()}`,
    vnp_CardType: 'ATM',
    vnp_OrderInfo: `Thanh toan khoa hoc ${orderCode}`,
    vnp_PayDate: createDate,
    vnp_ResponseCode: '00',
    vnp_TmnCode: tmnCode,
    vnp_TransactionNo: `${Date.now()}`,
    vnp_TransactionStatus: '00',
    vnp_TxnRef: orderCode,
  };

  const sorted = sortObject(vnpParams);
  const signData = buildQueryString(sorted);
  const hmac = crypto.createHmac('sha512', hashSecret);
  const signed = hmac.update(Buffer.from(signData, 'utf-8')).digest('hex');

  const redirectUrl = `${returnUrl}?${signData}&vnp_SecureHash=${signed}`;

  return {
    success: true,
    redirectUrl,
  };
}
