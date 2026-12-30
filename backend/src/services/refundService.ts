import { RefundRequest as RefundDecision } from '../domain/finance';
import { ServiceError } from '../utils/ServiceError';
import {
  accessedLecturesByEnrollment,
  REFUND_ACCESS_LIMIT,
} from '../utils/refundAccess';
import mongoose from 'mongoose';
import Order from '../models/Order';
import { Course } from '../models/Course';
import RefundRequest from '../models/RefundRequest';
import { UserInteraction } from '../models/UserInteraction';
import Certificate from '../models/Certificate';
import { User } from '../models/User';
import SystemConfig from '../models/SystemConfig';
import { Notification } from '../models/Notification';
import { QuizResult } from '../models/QuizResult';

const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

const notifyActiveAdmins = async (notification: {
  senderId: mongoose.Types.ObjectId;
  courseId: mongoose.Types.ObjectId;
  type: 'NEW_REFUND_REQUEST' | 'REFUND_REQUEST_CANCELLED';
  title: string;
  message: string;
}) => {
  try {
    const admins = await User.find({ role: 'ADMIN', status: 'ACTIVE' })
      .select('_id')
      .lean();
    await Promise.allSettled(
      admins.map((admin) =>
        Notification.create({
          ...notification,
          recipientId: admin._id,
        }),
      ),
    );
  } catch (error) {
    console.error('[RefundController] Could not notify admins:', error);
  }
};

const notifyRefundStudent = async (notification: {
  recipientId: mongoose.Types.ObjectId;
  senderId?: mongoose.Types.ObjectId | null;
  courseId: mongoose.Types.ObjectId;
  title: string;
  message: string;
}) => {
  try {
    await Notification.create({
      ...notification,
      type: 'REFUND_STATUS_UPDATED',
    });
  } catch (error) {
    console.error('[RefundController] Could not notify student:', error);
  }
};

/**
 * Hàm kiểm tra 3 điều kiện hoàn tiền:
 * 1. Thời gian thanh toán tính đến hiện tại trong vòng 14 ngày.
 * 2. Học viên chưa truy cập quá 2 bài giảng có phí (không phụ thuộc % tự đánh dấu tiến độ).
 * 3. Khóa học chưa phát sinh/chưa lấy chứng chỉ hoàn thành.
 */
export const evaluateRefundConditions = async (
  userId: string | mongoose.Types.ObjectId,
  order: any,
): Promise<{
  isEligible: boolean;
  errorCode?:
    | 'OVER_14_DAYS'
    | 'COMPLETED_3_OR_MORE'
    | 'CERTIFICATE_ISSUED'
    | 'ALREADY_REQUESTED'
    | 'MANUAL_ENROLLMENT_NON_REFUNDABLE'
    | 'EXCEEDED_MAX_REFUND_LIMIT';
  errorMessage?: string;
  daysPassed: number;
  completedLecturesCount: number;
  hasCertificate: boolean;
  refundCount?: number;
  maxRefunds?: number;
  pointConversionRate?: number;
  estimatedPoints?: number;
}> => {
  const targetCourseId =
    order.courseId && typeof order.courseId === 'object' && order.courseId._id
      ? order.courseId._id
      : order.courseId;

  const now = Date.now();
  const paymentTime = new Date(order.createdAt).getTime();
  const diffTime = now - paymentTime;
  const daysPassed = Math.floor(diffTime / (1000 * 60 * 60 * 24));

  // Lấy cấu hình tỷ lệ quy đổi PurrPoint và số lần hoàn tiền tối đa
  const maxRefundsConfig = await SystemConfig.findOne({
    keyName: 'MAX_REFUND_TIMES_PER_USER',
  });
  const maxRefunds = maxRefundsConfig
    ? Number.parseInt(maxRefundsConfig.valueText) || 3
    : 3;

  const rateConfig = await SystemConfig.findOne({
    keyName: 'PURR_POINT_RATE_VND',
  });
  const pointConversionRate = rateConfig
    ? Number.parseInt(rateConfig.valueText) || 1000
    : 1000;
  const estimatedPoints =
    order.refundPoints ?? Math.floor((order.amount || 0) / pointConversionRate);

  // Kiểm tra số lần đã hoàn tiền thành công của học viên
  const approvedRefundsCount = await RefundRequest.countDocuments({
    userId,
    status: 'APPROVED',
  });

  if (approvedRefundsCount >= maxRefunds) {
    return {
      isEligible: false,
      errorCode: 'EXCEEDED_MAX_REFUND_LIMIT',
      errorMessage: `Bạn đã sử dụng hết số lần hoàn tiền tối đa cho phép trên nền tảng (${maxRefunds} lần).`,
      daysPassed,
      completedLecturesCount: 0,
      hasCertificate: false,
      refundCount: approvedRefundsCount,
      maxRefunds,
      pointConversionRate,
      estimatedPoints,
    };
  }

  // Kiểm tra yêu cầu hoàn tiền đang tồn tại
  const existingRequest = await RefundRequest.findOne({
    orderId: order._id,
    status: { $in: ['PENDING', 'APPROVED'] },
  });
  if (
    existingRequest ||
    order.status === 'REFUND_PENDING' ||
    order.status === 'REFUNDED'
  ) {
    return {
      isEligible: false,
      errorCode: 'ALREADY_REQUESTED',
      errorMessage:
        'Đơn hàng này đã có yêu cầu hoàn tiền đang được xử lý hoặc đã hoàn tiền.',
      daysPassed,
      completedLecturesCount: 0,
      hasCertificate: false,
      refundCount: approvedRefundsCount,
      maxRefunds,
      pointConversionRate,
      estimatedPoints,
    };
  }

  // Khóa hoàn toàn hoàn tiền nếu là ghi danh thủ công từ giảng viên
  if (order.isManualEnrollment) {
    return {
      isEligible: false,
      errorCode: 'MANUAL_ENROLLMENT_NON_REFUNDABLE',
      errorMessage:
        'Khóa học này được ghi danh thủ công bởi giảng viên, không áp dụng chính sách hoàn tiền.',
      daysPassed,
      completedLecturesCount: 0,
      hasCertificate: false,
      refundCount: approvedRefundsCount,
      maxRefunds,
      pointConversionRate,
      estimatedPoints,
    };
  }

  // Điều kiện 1 (  / Exception 2a): Trong vòng 14 ngày
  if (diffTime > FOURTEEN_DAYS_MS) {
    return {
      isEligible: false,
      errorCode: 'OVER_14_DAYS',
      errorMessage:
        'Đã quá thời hạn 14 ngày kể từ ngày thanh toán, không thể gửi yêu cầu hoàn tiền.',
      daysPassed,
      completedLecturesCount: 0,
      hasCertificate: false,
    };
  }

  // Điều kiện 2: chỉ cần mở bài học là đã tính truy cập; không dùng trạng thái tự đánh dấu hoàn thành.
  const progressInteractions = await UserInteraction.find({
    userId,
    courseId: targetCourseId,
    actionType: 'PROGRESS',
  }).lean();

  const catalog = await Course.findById(targetCourseId)
    .select(
      'sections.lectures._id sections.lectures.title sections.lectures.isPreview',
    )
    .lean();
  const accesses = accessedLecturesByEnrollment(
    progressInteractions,
    catalog ? [catalog] : [],
  );
  const accessedCount = accesses.get(`${userId}_${targetCourseId}`)?.size ?? 0;
  // Đã nộp bất kỳ bài kiểm tra nào thì đã sử dụng nội dung khóa học,
  // không còn đủ điều kiện hoàn tiền dù lịch sử mở bài bị thiếu.
  const submittedQuiz = await QuizResult.exists({
    studentId: userId,
    courseId: targetCourseId,
    status: { $in: ['PENDING_GRADING', 'GRADED'] },
  });
  if (submittedQuiz) {
    return {
      isEligible: false,
      errorCode: 'COMPLETED_3_OR_MORE',
      errorMessage: 'Bạn đã nộp bài kiểm tra, không đủ điều kiện hoàn tiền.',
      daysPassed,
      completedLecturesCount: accessedCount,
      hasCertificate: false,
    };
  }
  if (accessedCount >= REFUND_ACCESS_LIMIT) {
    return {
      isEligible: false,
      errorCode: 'COMPLETED_3_OR_MORE',
      errorMessage:
        'Bạn đã truy cập từ 2 bài giảng có phí trở lên, không đủ điều kiện hoàn tiền.',
      daysPassed,
      completedLecturesCount: accessedCount,
      hasCertificate: false,
    };
  }

  // Điều kiện 3 (  / Exception 2c): Khóa học chưa phát sinh/chưa lấy chứng chỉ hoàn thành
  const cert = await Certificate.findOne({
    userId,
    courseId: targetCourseId,
  });

  const certInteraction = await UserInteraction.findOne({
    userId,
    courseId: targetCourseId,
    actionType: 'PROGRESS',
    'metadata.certificateIssued': true,
  });

  const hasCertificate = Boolean(cert || certInteraction);
  if (hasCertificate) {
    return {
      isEligible: false,
      errorCode: 'CERTIFICATE_ISSUED',
      errorMessage:
        'Khóa học này đã được cấp chứng chỉ hoàn thành, không thể thực hiện hoàn tiền.',
      daysPassed,
      completedLecturesCount: accessedCount,
      hasCertificate: true,
    };
  }

  return {
    isEligible: true,
    estimatedPoints,
    pointConversionRate,
    daysPassed,
    completedLecturesCount: accessedCount,
    hasCertificate: false,
  };
};

export async function checkEligibility(
  userId: mongoose.Types.ObjectId | undefined,
  orderId: string,
) {
  if (!userId) {
    throw new ServiceError(401, {
      success: false,
      isEligible: false,
      errorMessage: 'Vui lòng đăng nhập.',
    });
  }

  const orderQuery: any = { userId };
  if (mongoose.Types.ObjectId.isValid(orderId)) {
    orderQuery._id = orderId;
  } else {
    orderQuery.orderCode = orderId;
  }

  const order = await Order.findOne(orderQuery).populate(
    'courseId',
    'title thumbnailUrl price instructorId',
  );

  if (!order) {
    throw new ServiceError(404, {
      success: false,
      isEligible: false,
      errorMessage: 'Không tìm thấy đơn hàng.',
    });
  }

  if (order.status !== 'PAID') {
    return {
      success: true,
      isEligible: false,
      errorMessage:
        'Chỉ đơn hàng đã thanh toán thành công mới có thể yêu cầu hoàn tiền.',
    };
  }

  const evaluation = await evaluateRefundConditions(userId, order);
  return {
    success: true,
    order: {
      _id: order._id,
      orderCode: order.orderCode,
      amount: order.amount,
      createdAt: order.createdAt,
      course: order.courseId,
    },
    ...evaluation,
  };
}

export async function createRefundRequest(
  userId: mongoose.Types.ObjectId | undefined,
  studentName: string,
  input: {
    orderId: string;
    reason: string;
    notes?: string;
  },
) {
  const { orderId, reason, notes } = input;

  if (!userId) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập.',
    });
  }

  if (!orderId || !reason || !reason.trim()) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng chọn lý do hoàn tiền.',
    });
  }

  const orderQuery: any = { userId };
  if (mongoose.Types.ObjectId.isValid(orderId)) {
    orderQuery._id = orderId;
  } else {
    orderQuery.orderCode = orderId;
  }

  const order = await Order.findOne(orderQuery);
  if (!order) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy đơn hàng.',
    });
  }

  if (order.status !== 'PAID') {
    throw new ServiceError(
      ['REFUND_PENDING', 'REFUNDED'].includes(order.status) ? 409 : 400,
      {
        success: false,
        message:
          'Đơn hàng không ở trạng thái ĐÃ THANH TOÁN, không thể gửi yêu cầu hoàn tiền.',
      },
    );
  }

  // Kiểm tra tính hợp lệ của 3 điều kiện
  const evaluation = await evaluateRefundConditions(userId, order);
  const decision = new RefundDecision(
    { status: 'DRAFT', userId, reason: reason.trim() },
    String(order._id),
    evaluation,
  );
  if (!decision.checkEligibility()) {
    throw new ServiceError(
      evaluation.errorCode === 'ALREADY_REQUESTED' ? 409 : 400,
      {
        success: false,
        message: evaluation.errorMessage || 'Không đủ điều kiện hoàn tiền.',
        errorCode: evaluation.errorCode,
      },
    );
  }

  // Lấy thông tin giảng viên từ khóa học
  const course = await Course.findById(order.courseId);
  let instructorId: mongoose.Types.ObjectId | undefined;
  if (course && course.instructorId) {
    instructorId = course.instructorId as unknown as mongoose.Types.ObjectId;
  }

  // Tạo yêu cầu hoàn tiền mới ở trạng thái PENDING (Flow 5)
  decision.submit();
  const refundRequest = new RefundRequest({
    orderId: order._id,
    userId,
    courseId: order.courseId,
    instructorId,
    amount: order.amount,
    reason: reason.trim(),
    notes: notes?.trim() || '',
    status: decision.status,
  });
  const persistRefundRequest = async (session?: mongoose.ClientSession) => {
    const claimed = await Order.updateOne(
      { _id: order._id, status: 'PAID' },
      {
        $set: {
          status: 'REFUND_PENDING',
          refundPoints: evaluation.estimatedPoints,
        },
      },
      session ? { session } : undefined,
    );
    if (!claimed.modifiedCount)
      throw new ServiceError(409, { message: 'Đơn hàng đã được xử lý.' });
    await refundRequest.save(session ? { session } : undefined);
  };

  // Tạo yêu cầu hoàn tiền dùng conditional update để claim đơn hàng. Cách này
  // chạy được cả trên MongoDB standalone, nơi không hỗ trợ transaction. Điều
  // kiện status: PAID vẫn ngăn hai request cùng lúc tạo yêu cầu trùng nhau.
  await persistRefundRequest();

  const requesterName = studentName;
  await Promise.all([
    notifyRefundStudent({
      recipientId: userId,
      senderId: userId,
      courseId: order.courseId,
      title: 'Đã tiếp nhận yêu cầu hoàn tiền',
      message: `Yêu cầu hoàn tiền khóa học của bạn đã được gửi và đang chờ Admin xem xét.`,
    }),
    notifyActiveAdmins({
      senderId: userId,
      courseId: order.courseId,
      type: 'NEW_REFUND_REQUEST',
      title: 'Có yêu cầu hoàn tiền mới',
      message: `${requesterName} vừa gửi yêu cầu hoàn tiền cho một khóa học.`,
    }),
  ]);

  return {
    success: true,
    message:
      'Yêu cầu hoàn tiền của bạn đã được gửi thành công và đang chờ xem xét xử lý.',
    refundRequest,
  };
}

export async function cancelRefundRequest(
  userId: mongoose.Types.ObjectId | undefined,
  studentName: string,
  id: string | string[],
) {
  if (!userId) {
    throw new ServiceError(401, { message: 'Vui lòng đăng nhập.' });
  }

  const refundRequest = await RefundRequest.findOne({
    _id: id,
    userId,
  });

  if (!refundRequest) {
    throw new ServiceError(404, {
      message: 'Không tìm thấy yêu cầu hoàn tiền.',
    });
  }

  if (refundRequest.status !== 'PENDING') {
    throw new ServiceError(409, {
      success: false,
      message:
        'Chỉ có thể hủy yêu cầu hoàn tiền khi đang ở trạng thái CHỜ DUYỆT (PENDING).',
    });
  }

  // 4a2. Chuyển trạng thái yêu cầu thành CANCELLED
  new RefundDecision(refundRequest, String(refundRequest.orderId)).cancel();
  refundRequest.cancelledAt = new Date();
  await refundRequest.save();

  const order = await Order.findById(refundRequest.orderId);
  if (order && order.status === 'REFUND_PENDING') {
    order.status = 'PAID';
    await order.save();
  }

  await notifyActiveAdmins({
    senderId: userId,
    courseId: refundRequest.courseId,
    type: 'REFUND_REQUEST_CANCELLED',
    title: 'Yêu cầu hoàn tiền đã bị hủy',
    message: `${studentName} đã hủy yêu cầu hoàn tiền.`,
  });

  return {
    success: true,
    message:
      'Đã hủy yêu cầu hoàn tiền thành công. Quyền truy cập bài học đã được khôi phục.',
    refundRequest,
  };
}

export async function getMyRefundRequests(
  userId: mongoose.Types.ObjectId | undefined,
) {
  if (!userId) {
    throw new ServiceError(401, { message: 'Vui lòng đăng nhập.' });
  }

  const requests = await RefundRequest.find({ userId })
    .populate('courseId', 'title slug thumbnailUrl price')
    .populate(
      'orderId',
      'orderCode amount refundPoints paymentMethod createdAt',
    )
    .sort({ createdAt: -1 });

  return { success: true, requests };
}

export async function getAdminRefundRequests(filters: {
  status?: string;
  search?: string;
}) {
  const { status, search } = filters;
  const query: Record<string, any> = {};

  if (status && status !== 'ALL') {
    query.status = status;
  }

  let requests = await RefundRequest.find(query)
    .populate('userId', 'fullName email avatarUrl phoneNumber')
    .populate('instructorId', 'fullName email')
    .populate('courseId', 'title slug thumbnailUrl price')
    .populate(
      'orderId',
      'orderCode amount refundPoints paymentMethod createdAt',
    )
    .populate('processedBy', 'fullName email')
    .sort({ createdAt: -1 });

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    requests = requests.filter((r: any) => {
      const studentName = r.userId?.fullName?.toLowerCase() || '';
      const studentEmail = r.userId?.email?.toLowerCase() || '';
      const courseTitle = r.courseId?.title?.toLowerCase() || '';
      const orderCode = r.orderId?.orderCode?.toLowerCase() || '';
      return (
        studentName.includes(q) ||
        studentEmail.includes(q) ||
        courseTitle.includes(q) ||
        orderCode.includes(q)
      );
    });
  }

  return { success: true, requests };
}

export async function processAdminRefund(
  adminId: mongoose.Types.ObjectId | undefined,
  input: {
    action: 'APPROVE' | 'REJECT';
    rejectionReason?: string;
    adminNotes?: string;
  },
  id: string | string[],
) {
  const { action, rejectionReason, adminNotes } = input;

  if (!['APPROVE', 'REJECT'].includes(action)) {
    throw new ServiceError(400, {
      message: 'Hành động không hợp lệ (APPROVE hoặc REJECT).',
    });
  }

  const refundRequest = await RefundRequest.findById(id);
  if (!refundRequest) {
    throw new ServiceError(404, {
      message: 'Không tìm thấy yêu cầu hoàn tiền.',
    });
  }

  if (refundRequest.status !== 'PENDING') {
    throw new ServiceError(409, {
      success: false,
      message: 'Yêu cầu này đã được xử lý trước đó hoặc đã bị hủy.',
    });
  }

  const order = await Order.findById(refundRequest.orderId);

  if (action === 'APPROVE') {
    // Lấy cấu hình tỷ lệ quy đổi điểm PurrPoint (mặc định 1000 VNĐ = 1 Point)
    const rateConfig = await SystemConfig.findOne({
      keyName: 'PURR_POINT_RATE_VND',
    });
    const vndPerPoint = rateConfig
      ? Math.max(1, Number.parseInt(rateConfig.valueText) || 1000)
      : 1000;
    const pointsToAdd =
      order?.refundPoints ?? Math.floor(refundRequest.amount / vndPerPoint);

    const approveWithoutTransaction = async () => {
      const approval = new RefundDecision(
        { status: refundRequest.status },
        String(refundRequest.orderId),
      );
      approval.approve();
      const claimed = await RefundRequest.updateOne(
        { _id: id, status: 'PENDING' },
        {
          $set: {
            status: approval.status,
            processedBy: adminId,
            processedAt: approval.processedAt,
            pointsRefunded: pointsToAdd,
            ...(adminNotes ? { adminNotes: adminNotes.trim() } : {}),
          },
        },
        undefined,
      );
      if (!claimed.modifiedCount) return false;
      const updated = await Order.updateOne(
        { _id: refundRequest.orderId, status: 'REFUND_PENDING' },
        { $set: { status: 'REFUNDED' } },
        undefined,
      );
      if (!updated.modifiedCount)
        throw new Error('Trạng thái đơn hoàn tiền đã thay đổi.');
      if (pointsToAdd > 0) {
        const credited = await User.updateOne(
          { _id: refundRequest.userId },
          { $inc: { purrPoints: pointsToAdd } },
          undefined,
        );
        if (!credited.matchedCount)
          throw new Error('Không tìm thấy tài khoản nhận điểm.');
      }
      await UserInteraction.deleteMany(
        {
          userId: refundRequest.userId,
          courseId: refundRequest.courseId,
          actionType: 'ENROLL',
        },
        undefined,
      );
      return true;
    };
    const approved = await approveWithoutTransaction();
    if (!approved) {
      throw new ServiceError(409, { message: 'Yêu cầu đã được xử lý.' });
    }

    await notifyRefundStudent({
      recipientId: refundRequest.userId,
      senderId: adminId || null,
      courseId: refundRequest.courseId,
      title: 'Yêu cầu hoàn tiền đã được duyệt',
      message: `Yêu cầu hoàn tiền của bạn đã được duyệt. ${pointsToAdd.toLocaleString('vi-VN')} điểm PurrPoint đã được cộng vào tài khoản.`,
    });

    return {
      success: true,
      message: `Đã phê duyệt hoàn tiền thành công. Tiền hoàn đã được quy đổi thành ${pointsToAdd.toLocaleString('vi-VN')} điểm PurrPoint và cộng vào tài khoản học viên.`,
      refundRequest: await RefundRequest.findById(id),
      pointsRefunded: pointsToAdd,
    };
  } else {
    // REJECT
    if (!rejectionReason || !rejectionReason.trim()) {
      throw new ServiceError(400, {
        message: 'Vui lòng cung cấp lý do từ chối hoàn tiền.',
      });
    }

    new RefundDecision(refundRequest, String(refundRequest.orderId)).reject(
      rejectionReason,
    );
    refundRequest.processedBy = adminId;
    refundRequest.processedAt = new Date();
    if (adminNotes) refundRequest.adminNotes = adminNotes.trim();
    await refundRequest.save();

    // Khôi phục lại trạng thái đơn hàng thành PAID để học viên tiếp tục học bình thường
    if (order) {
      order.status = 'PAID';
      await order.save();
    }

    await notifyRefundStudent({
      recipientId: refundRequest.userId,
      senderId: adminId || null,
      courseId: refundRequest.courseId,
      title: 'Yêu cầu hoàn tiền bị từ chối',
      message: `Yêu cầu hoàn tiền của bạn bị từ chối. Lý do: ${rejectionReason.trim()}`,
    });

    return {
      success: true,
      message:
        'Đã từ chối yêu cầu hoàn tiền. Quyền truy cập bài học đã được mở lại cho học viên.',
      refundRequest,
    };
  }
}

export async function getInstructorRefundRequests(
  instructorId: mongoose.Types.ObjectId | undefined,
) {
  if (!instructorId) {
    throw new ServiceError(401, {
      message: 'Vui lòng đăng nhập tài khoản Giảng viên.',
    });
  }

  // 1. Tìm tất cả các khóa học của giảng viên này
  const myCourses = await Course.find({
    $or: [
      { instructorId: new mongoose.Types.ObjectId(instructorId) },
      { instructorId: String(instructorId) },
    ],
  }).select('_id title price slug thumbnailUrl');

  const courseIds = myCourses.map((c: any) => c._id);

  // 2. Tìm tất cả RefundRequest thuộc các khóa học này
  const requests = await RefundRequest.find({
    courseId: { $in: courseIds },
  })
    .sort({ createdAt: -1 })
    .populate('userId', 'fullName email avatarUrl')
    .populate('courseId', 'title slug thumbnailUrl price')
    .populate('orderId', 'amount paymentMethod status createdAt')
    .lean();

  // 3. Thống kê tác động doanh thu
  const totalRequests = requests.length;
  const pendingCount = requests.filter(
    (r: any) => r.status === 'PENDING',
  ).length;
  const approvedCount = requests.filter(
    (r: any) => r.status === 'APPROVED',
  ).length;
  const rejectedCount = requests.filter(
    (r: any) => r.status === 'REJECTED',
  ).length;

  // Tổng số tiền đã hoàn trả (doanh thu bị giảm trừ)
  const refundedRevenue = requests
    .filter((r: any) => r.status === 'APPROVED')
    .reduce(
      (sum: number, r: any) => sum + (r.orderId?.amount || r.refundAmount || 0),
      0,
    );

  const pendingRefundRevenue = requests
    .filter((r: any) => r.status === 'PENDING')
    .reduce(
      (sum: number, r: any) => sum + (r.orderId?.amount || r.refundAmount || 0),
      0,
    );

  return {
    success: true,
    data: {
      totalRequests,
      pendingCount,
      approvedCount,
      rejectedCount,
      refundedRevenue,
      pendingRefundRevenue,
      requests,
    },
  };
}
