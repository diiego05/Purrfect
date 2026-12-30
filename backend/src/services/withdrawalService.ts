import { OrderItem } from '../domain/commerce';
import { InstructorWallet, InstructorWithdrawal } from '../domain/finance';
import { User } from '../models/User';
import { ServiceError } from '../utils/ServiceError';
import {
  accessedLecturesByEnrollment,
  REFUND_ACCESS_LIMIT,
} from '../utils/refundAccess';
import mongoose from 'mongoose';
import { Course } from '../models/Course';
import Order from '../models/Order';
import WithdrawalRequest from '../models/WithdrawalRequest';
import SystemConfig from '../models/SystemConfig';
import { UserInteraction } from '../models/UserInteraction';
import Certificate from '../models/Certificate';

const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Lấy số tiền rút tối thiểu từ SystemConfig (mặc định 200,000 VNĐ)
 */
const getMinWithdrawalAmount = async (): Promise<number> => {
  try {
    const config = await SystemConfig.findOne({
      keyName: 'MIN_WITHDRAWAL_AMOUNT',
    });
    if (config && config.valueText) {
      const val = Number.parseFloat(config.valueText);
      if (!Number.isNaN(val) && val >= 0) return val;
    }
  } catch (err) {
    console.warn('Lỗi lấy MIN_WITHDRAWAL_AMOUNT:', err);
  }
  return 200000;
};

// Hoa hồng tính trên đúng số tiền học viên thực trả (sau mã giảm giá).
const getCommissionRate = async (): Promise<number> => {
  const config = await SystemConfig.findOne({
    keyName: 'COMMISSION_RATE_PERCENT',
  }).lean();
  const value = Number(config?.valueText);
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 15;
};

/**
 * Helper tính toán trạng thái thanh toán và giải tỏa doanh thu (Clearance & Escrow)
 * Logic: Tiền của khóa học vừa được bán phải ở trạng thái PENDING (Tạm giữ bảo lưu hoàn tiền)
 * Khi nào khóa học hết hạn hoàn trả (>14 ngày) hoặc không còn khả dụng hoàn trả
 * (học viên đã học >= 3 bài hoặc đã cấp chứng chỉ) thì mới ở trạng thái CÓ THỂ RÚT ĐƯỢC.
 */
export async function calculateInstructorRevenueBreakdown(
  instructorId: string | mongoose.Types.ObjectId,
  session: mongoose.ClientSession | null = null,
) {
  const commissionRate = await getCommissionRate();
  const courses = await Course.find({
    $or: [
      { instructorId: new mongoose.Types.ObjectId(instructorId) },
      { instructorId: String(instructorId) },
    ],
  })
    .session(session)
    .select(
      '_id title price sections.lectures._id sections.lectures.title sections.lectures.isPreview',
    )
    .lean();

  const courseIds = courses.map((c: any) => c._id);
  const courseMap = new Map<string, any>();
  courses.forEach((c: any) => courseMap.set(String(c._id), c));

  const orders = await Order.find({
    courseId: { $in: courseIds },
    status: { $in: ['PAID', 'REFUND_PENDING', 'REFUNDED'] },
  })
    .session(session)
    .select('orderCode userId courseId status amount createdAt')
    .sort({ createdAt: -1 })
    .lean();

  const userIds = [...new Set(orders.map((o) => String(o.userId)))].map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  // Collapse repeated progress events in Mongo before loading distinct lecture references.
  const progressQuery = UserInteraction.aggregate([
    {
      $match: {
        userId: { $in: userIds },
        courseId: { $in: courseIds },
        actionType: 'PROGRESS',
        'metadata.action': { $ne: 'ENTER_LEARNING_ROOM' },
      },
    },
    {
      $group: {
        _id: {
          userId: '$userId',
          courseId: '$courseId',
          lectureId: '$metadata.lectureId',
          sectionIndex: '$metadata.sectionIndex',
          lectureIndex: '$metadata.lectureIndex',
          lectureTitle: '$metadata.lectureTitle',
          billableLectureId: '$metadata.billableLectureId',
        },
      },
    },
    {
      $project: {
        _id: 0,
        userId: '$_id.userId',
        courseId: '$_id.courseId',
        metadata: '$_id',
      },
    },
  ]).allowDiskUse(true);
  if (session) progressQuery.session(session);
  const accesses = accessedLecturesByEnrollment(await progressQuery, courses);
  const certificates = await Certificate.find({
    userId: { $in: userIds },
    courseId: { $in: courseIds },
  })
    .select('userId courseId')
    .session(session)
    .lean();

  const certSet = new Set<string>();
  certificates.forEach((cert: any) => {
    certSet.add(`${String(cert.userId)}_${String(cert.courseId)}`);
  });

  let totalRevenue = 0;
  let pendingClearanceAmount = 0;
  let clearedRevenue = 0;
  let pendingOrdersCount = 0;
  let clearedOrdersCount = 0;

  const now = Date.now();
  const orderClearanceDetails = orders.map((ord: any) => {
    const targetCourse = courseMap.get(String(ord.courseId));
    const courseTitle = targetCourse?.title || 'Khóa học';
    const grossAmount = ord.amount || 0;
    const line = new OrderItem(
      String(ord._id),
      String(ord.courseId),
      grossAmount,
      ord.createdAt,
      'PENDING',
      undefined,
      commissionRate,
    );
    const commissionAmount = line.platformFee;
    const ordAmount = line.calculateInstructorEarnings();
    const paymentTime = new Date(ord.createdAt).getTime();
    const diffTime = now - paymentTime;
    const daysPassed = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    const mapKey = `${String(ord.userId)}_${String(ord.courseId)}`;
    const accessedCount = accesses.get(mapKey)?.size || 0;
    const hasCertificate = certSet.has(mapKey);

    if (ord.status === 'REFUNDED') {
      return {
        orderId: String(ord._id),
        orderCode: ord.orderCode,
        courseId: String(ord.courseId),
        courseTitle,
        amount: ordAmount,
        grossAmount,
        commissionAmount,
        createdAt: ord.createdAt,
        status: 'REFUNDED' as const,
        statusLabel: 'Đã hoàn tiền cho học viên',
        isCleared: false,
        isPendingClearance: false,
        reason:
          'Đơn hàng đã được hoàn tiền cho học viên, không tính vào doanh thu.',
        daysPassed,
        daysRemaining: 0,
        completedLecturesCount: accessedCount,
        hasCertificate,
      };
    }

    if (ord.status === 'REFUND_PENDING') {
      return {
        orderId: String(ord._id),
        orderCode: ord.orderCode,
        courseId: String(ord.courseId),
        courseTitle,
        amount: ordAmount,
        grossAmount,
        commissionAmount,
        createdAt: ord.createdAt,
        status: 'REFUND_PENDING' as const,
        statusLabel: 'Đang khiếu nại hoàn tiền',
        isCleared: false,
        isPendingClearance: false,
        reason:
          'Đơn hàng đang có yêu cầu hoàn tiền chờ giải quyết, doanh thu bị tạm khóa.',
        daysPassed,
        daysRemaining: 0,
        completedLecturesCount: accessedCount,
        hasCertificate,
      };
    }

    // Đơn hàng PAID:
    totalRevenue += ordAmount;

    // Kiểm tra điều kiện mở khóa rút tiền:
    const isOver14Days = diffTime > FOURTEEN_DAYS_MS;
    const reachedAccessLimit = accessedCount >= REFUND_ACCESS_LIMIT;
    const isCertIssued = hasCertificate;

    const isNonRefundable = isOver14Days || reachedAccessLimit || isCertIssued;

    if (isNonRefundable) {
      clearedRevenue += ordAmount;
      clearedOrdersCount += 1;

      let clearReason = 'Đã đủ điều kiện mở khóa rút tiền';
      if (isOver14Days) {
        clearReason = `Đã quá thời hạn 14 ngày bảo lưu hoàn tiền (${daysPassed} ngày kể từ ngày mua).`;
      } else if (reachedAccessLimit) {
        clearReason = `Học viên đã truy cập ${accessedCount} bài giảng (mất quyền yêu cầu hoàn trả theo quy định).`;
      } else if (isCertIssued) {
        clearReason =
          'Học viên đã nhận chứng chỉ tốt nghiệp khóa học (không thể hoàn tiền).';
      }

      return {
        orderId: String(ord._id),
        orderCode: ord.orderCode,
        courseId: String(ord.courseId),
        courseTitle,
        amount: ordAmount,
        grossAmount,
        commissionAmount,
        createdAt: ord.createdAt,
        status: 'CLEARED' as const,
        statusLabel: 'Khả dụng có thể rút',
        isCleared: true,
        isPendingClearance: false,
        reason: clearReason,
        daysPassed,
        daysRemaining: 0,
        completedLecturesCount: accessedCount,
        hasCertificate,
      };
    }

    // Đơn hàng mới bán: trong vòng 14 ngày & học < 3 bài & chưa cấp chứng chỉ -> PENDING (Tạm giữ bảo lưu)
    pendingClearanceAmount += ordAmount;
    pendingOrdersCount += 1;
    const daysRemaining = Math.max(1, 14 - daysPassed);

    return {
      orderId: String(ord._id),
      orderCode: ord.orderCode,
      courseId: String(ord.courseId),
      courseTitle,
      amount: ordAmount,
      grossAmount,
      commissionAmount,
      createdAt: ord.createdAt,
      status: 'PENDING_CLEARANCE' as const,
      statusLabel: 'Đang tạm giữ bảo lưu',
      isCleared: false,
      isPendingClearance: true,
      reason: `Đang trong thời hạn bảo lưu 14 ngày (còn ${daysRemaining} ngày, học viên đã truy cập ${accessedCount}/2 bài).`,
      daysPassed,
      daysRemaining,
      completedLecturesCount: accessedCount,
      hasCertificate,
    };
  });

  return {
    courses,
    orders,
    commissionRate,
    totalRevenue,
    pendingClearanceAmount,
    clearedRevenue,
    pendingOrdersCount,
    clearedOrdersCount,
    orderClearanceDetails,
  };
}

export async function getInstructorBalance(
  instructorId: mongoose.Types.ObjectId | undefined,
) {
  if (!instructorId) {
    throw new ServiceError(401, { message: 'Vui lòng đăng nhập.' });
  }

  const breakdown = await calculateInstructorRevenueBreakdown(instructorId);

  // Tìm các khoản đã rút hoặc đang chờ rút
  const withdrawals = await WithdrawalRequest.find({
    instructorId: new mongoose.Types.ObjectId(instructorId),
  }).sort({ createdAt: -1 });

  const wallet = new InstructorWallet(
    breakdown.totalRevenue,
    breakdown.clearedRevenue,
    withdrawals,
    String(instructorId),
  );
  const {
    frozenBalance: pendingWithdrawalAmount,
    totalWithdrawn: approvedWithdrawalAmount,
    availableBalance,
  } = wallet;

  const minWithdrawal = await getMinWithdrawalAmount();

  return {
    success: true,
    data: {
      totalRevenue: breakdown.totalRevenue,
      pendingClearanceAmount: breakdown.pendingClearanceAmount,
      clearedRevenue: breakdown.clearedRevenue,
      availableBalance,
      pendingWithdrawalAmount,
      approvedWithdrawalAmount,
      minWithdrawal,
      coursesCount: breakdown.courses.length,
      ordersCount: breakdown.orders.length,
      pendingOrdersCount: breakdown.pendingOrdersCount,
      clearedOrdersCount: breakdown.clearedOrdersCount,
      withdrawals,
      orderClearanceDetails: breakdown.orderClearanceDetails,
    },
  };
}

export async function createWithdrawalRequest(
  instructorId: mongoose.Types.ObjectId | undefined,
  input: {
    amount: number;
    bankName?: string;
    bankAccount?: string;
    accountHolder?: string;
    paymentMethod?: 'BANK_ACCOUNT' | 'QR';
    notes?: string;
    qrCodeUrl?: string;
  },
) {
  if (!instructorId) {
    throw new ServiceError(401, { message: 'Vui lòng đăng nhập.' });
  }

  const {
    amount,
    bankName,
    bankAccount,
    accountHolder,
    paymentMethod = 'BANK_ACCOUNT',
    notes,
    qrCodeUrl,
  } = input;

  const numAmount = Number(amount);
  if (!Number.isSafeInteger(numAmount) || numAmount <= 0) {
    throw new ServiceError(400, { message: 'Số tiền rút không hợp lệ.' });
  }

  const minWithdrawal = await getMinWithdrawalAmount();
  if (numAmount < minWithdrawal) {
    throw new ServiceError(400, {
      message: `Số tiền rút tối thiểu là ${minWithdrawal.toLocaleString('vi-VN')} VNĐ.`,
    });
  }

  if (
    paymentMethod === 'BANK_ACCOUNT' &&
    (!bankName?.trim() || !bankAccount?.trim() || !accountHolder?.trim())
  ) {
    throw new ServiceError(400, {
      message:
        'Vui lòng điền đầy đủ thông tin ngân hàng, số tài khoản và tên chủ tài khoản.',
    });
  }
  if (paymentMethod === 'QR' && !qrCodeUrl?.trim()) {
    throw new ServiceError(400, {
      message: 'Vui lòng tải lên ảnh mã QR để nhận tiền.',
    });
  }
  if (!['BANK_ACCOUNT', 'QR'].includes(paymentMethod)) {
    throw new ServiceError(400, {
      message: 'Phương thức nhận tiền không hợp lệ.',
    });
  }

  // Tính toán số dư khả dụng thực tế dựa trên các đơn đã cleared
  const run = async (session?: mongoose.ClientSession) => {
    // Serialize balance checks for the same instructor. A conflicting transaction retries with a fresh snapshot.
    const owner = await User.updateOne(
      { _id: instructorId },
      { $inc: { withdrawalRevision: 1 } },
      session ? { session } : {},
    );
    if (!owner.matchedCount)
      throw new ServiceError(404, {
        message: 'Không tìm thấy tài khoản giảng viên.',
      });
    const breakdown = await calculateInstructorRevenueBreakdown(
      instructorId,
      session,
    );

    const withdrawalQuery = WithdrawalRequest.find({
      instructorId: new mongoose.Types.ObjectId(instructorId),
    });
    if (session) withdrawalQuery.session(session);
    const withdrawals = await withdrawalQuery.select('amount status').lean();
    const wallet = new InstructorWallet(
      breakdown.totalRevenue,
      breakdown.clearedRevenue,
      withdrawals,
      String(instructorId),
    );
    const availableBalance = wallet.getAvailableBalance();
    if (!wallet.canWithdraw(numAmount)) {
      if (breakdown.pendingClearanceAmount > 0) {
        throw new ServiceError(400, {
          message: `Số tiền muốn rút (${numAmount.toLocaleString('vi-VN')} VNĐ) vượt quá số dư khả dụng (${availableBalance.toLocaleString('vi-VN')} VNĐ). Bạn có ${breakdown.pendingClearanceAmount.toLocaleString('vi-VN')} VNĐ từ các khóa học vừa bán đang ở trạng thái Tạm giữ bảo lưu hoàn tiền (sẽ mở khóa rút khi đơn hàng quá 14 ngày hoặc học viên truy cập từ 3 bài trở lên).`,
        });
      } else {
        throw new ServiceError(400, {
          message: `Số dư khả dụng (${availableBalance.toLocaleString('vi-VN')} VNĐ) không đủ để thực hiện yêu cầu rút ${numAmount.toLocaleString('vi-VN')} VNĐ.`,
        });
      }
    }

    const withdrawalRequest = new WithdrawalRequest({
      instructorId: new mongoose.Types.ObjectId(instructorId),
      amount: numAmount,
      bankName:
        paymentMethod === 'QR' ? 'Chuyển khoản qua mã QR' : bankName!.trim(),
      bankAccount: paymentMethod === 'QR' ? '' : bankAccount!.trim(),
      accountHolder:
        paymentMethod === 'QR' ? '' : accountHolder!.trim().toUpperCase(),
      paymentMethod,
      notes: notes?.trim() || '',
      qrCodeUrl: paymentMethod === 'QR' ? qrCodeUrl!.trim() : '',
      status: 'PENDING',
    });
    new InstructorWithdrawal(withdrawalRequest).submit();
    await withdrawalRequest.save(session ? { session } : undefined);

    return {
      success: true,
      message:
        'Yêu cầu rút tiền của bạn đã được gửi thành công và đang chờ Admin duyệt.',
      withdrawalRequest,
    };
  };

  // MongoDB standalone (the usual local development setup) does not support
  // transactions. Keep the real transaction in production/replica sets, but
  // allow local withdrawal requests to work like the other payment flows.
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid' && !hello.isreplicaset)
    return run();
  try {
    return await mongoose.connection.transaction(run);
  } catch (error) {
    // Some MongoDB/proxy versions do not expose topology information through
    // `hello`, but still reject transactions. Retry once without a session.
    // This is only a fallback for the explicit standalone transaction error;
    // all other errors must keep their original behavior.
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('Transaction numbers are only allowed')) return run();
    throw error;
  }
}

export async function getAdminWithdrawals(filters: {
  status?: string;
  search?: string;
}) {
  const { status, search } = filters;
  const query: Record<string, any> = {};

  if (
    status &&
    ['PENDING', 'APPROVED', 'REJECTED', 'COMPLETED'].includes(String(status))
  ) {
    query.status = status;
  }

  let list = await WithdrawalRequest.find(query)
    .populate('instructorId', 'fullName email avatarUrl phoneNumber')
    .populate('processedBy', 'fullName email')
    .sort({ createdAt: -1 });

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    list = list.filter((w: any) => {
      const insName = w.instructorId?.fullName?.toLowerCase() || '';
      const insEmail = w.instructorId?.email?.toLowerCase() || '';
      const bank = w.bankName?.toLowerCase() || '';
      const acc = w.bankAccount?.toLowerCase() || '';
      const holder = w.accountHolder?.toLowerCase() || '';
      return (
        insName.includes(q) ||
        insEmail.includes(q) ||
        bank.includes(q) ||
        acc.includes(q) ||
        holder.includes(q)
      );
    });
  }

  return { success: true, withdrawals: list };
}

export async function processAdminWithdrawal(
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

  const item = await WithdrawalRequest.findById(id);
  if (!item) {
    throw new ServiceError(404, {
      message: 'Không tìm thấy yêu cầu rút tiền.',
    });
  }

  const withdrawal = new InstructorWithdrawal(item);
  if (!withdrawal.isPending()) {
    throw new ServiceError(409, {
      success: false,
      message: 'Yêu cầu rút tiền này đã được xử lý trước đó.',
    });
  }

  if (action === 'APPROVE') {
    withdrawal.approve();
    item.processedBy = adminId;
    item.processedAt = new Date();
    if (adminNotes) item.adminNotes = adminNotes.trim();
    await item.save();

    return {
      success: true,
      message: 'Đã phê duyệt yêu cầu rút tiền thành công cho giảng viên.',
      withdrawalRequest: item,
    };
  } else {
    if (!rejectionReason || !rejectionReason.trim()) {
      throw new ServiceError(400, {
        message: 'Vui lòng cung cấp lý do từ chối yêu cầu rút tiền.',
      });
    }

    withdrawal.reject(rejectionReason);
    item.processedBy = adminId;
    item.processedAt = new Date();
    if (adminNotes) item.adminNotes = adminNotes.trim();
    await item.save();

    return {
      success: true,
      message:
        'Đã từ chối yêu cầu rút tiền. Số tiền đã được hoàn lại vào số dư khả dụng của giảng viên.',
      withdrawalRequest: item,
    };
  }
}
