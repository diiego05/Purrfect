import mongoose from 'mongoose';

import ContentReport from '../models/ContentReport';

import CourseDiscussion from '../models/CourseDiscussion';

import CourseReview from '../models/CourseReview';

import { User } from '../models/User';

import type { ParsedQs } from 'qs';
import { Notification } from '../models/Notification';
import type { IUser } from '../models/User';
import { ServiceError } from '../utils/ServiceError';

export async function getReports(filters: ParsedQs) {
  const statusFilter = filters.status as string | undefined;
  const targetTypeFilter = filters.targetType as string | undefined;
  const pageStr = (filters.page as string) || '1';
  const limitStr = (filters.limit as string) || '20';

  const filter: Record<string, unknown> = {};
  if (statusFilter && statusFilter !== 'all') {
    filter.status = statusFilter.toUpperCase();
  }
  if (targetTypeFilter && targetTypeFilter !== 'all') {
    filter.targetType = targetTypeFilter.toUpperCase();
  }

  const pageNum = Math.max(1, Number.parseInt(pageStr, 10) || 1);
  const limitNum = Math.min(
    50,
    Math.max(1, Number.parseInt(limitStr, 10) || 20),
  );
  const skip = (pageNum - 1) * limitNum;

  const [reports, total, pendingCount, resolvedCount, dismissedCount] =
    await Promise.all([
      ContentReport.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate(
          'offendingUserId',
          'fullName email avatarUrl role violationCount',
        )
        .populate('reportedBy', 'fullName email avatarUrl')
        .populate('moderatedBy', 'fullName email avatarUrl'),
      ContentReport.countDocuments(filter),
      ContentReport.countDocuments({ status: 'PENDING' }),
      ContentReport.countDocuments({ status: 'RESOLVED' }),
      ContentReport.countDocuments({ status: 'DISMISSED' }),
    ]);

  // Enrich reports with actual content
  const enrichedReports = await Promise.all(
    reports.map(async (report) => {
      const reportObj = report.toObject();
      let targetContent = null;

      if (report.targetType === 'DISCUSSION') {
        targetContent = await CourseDiscussion.findById(report.targetId)
          .populate('userId', 'fullName email avatarUrl role')
          .populate('courseId', 'title slug');
      } else if (report.targetType === 'REVIEW') {
        targetContent = await CourseReview.findById(report.targetId)
          .populate('userId', 'fullName email avatarUrl role')
          .populate('courseId', 'title slug');
      }

      return {
        ...reportObj,
        targetContent: targetContent?.toObject() || null,
      };
    }),
  );

  return {
    success: true,
    data: {
      reports: enrichedReports,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
      },
      summary: {
        total: pendingCount + resolvedCount + dismissedCount,
        pending: pendingCount,
        resolved: resolvedCount,
        dismissed: dismissedCount,
      },
    },
  };
}

export async function getReportDetail(
  params: Record<string, string | string[]>,
) {
  const reportId = params.id as string;

  if (!mongoose.Types.ObjectId.isValid(reportId)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID báo cáo không hợp lệ',
    });
  }

  const report = await ContentReport.findById(reportId)
    .populate(
      'offendingUserId',
      'fullName email avatarUrl role violationCount isLocked lockedUntil',
    )
    .populate('reportedBy', 'fullName email avatarUrl')
    .populate('moderatedBy', 'fullName email avatarUrl');

  if (!report) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy báo cáo',
    });
  }

  let targetContent = null;
  if (report.targetType === 'DISCUSSION') {
    targetContent = await CourseDiscussion.findById(report.targetId)
      .populate('userId', 'fullName email avatarUrl role')
      .populate('courseId', 'title slug');
  } else if (report.targetType === 'REVIEW') {
    targetContent = await CourseReview.findById(report.targetId)
      .populate('userId', 'fullName email avatarUrl role')
      .populate('courseId', 'title slug');
  }

  return {
    success: true,
    data: {
      ...report.toObject(),
      targetContent: targetContent?.toObject() || null,
    },
  };
}

export async function moderateReport(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  const reportId = params.id as string;
  const { action, moderationAction } = input;
  // action: 'DISMISS' | 'HIDE_OR_DELETE'
  // moderationAction: 'HIDE' | 'DELETE' (khi action='HIDE_OR_DELETE')

  if (!mongoose.Types.ObjectId.isValid(reportId)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID báo cáo không hợp lệ',
    });
  }

  if (!action || !['DISMISS', 'HIDE_OR_DELETE'].includes(action)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Hành động không hợp lệ. Chọn DISMISS hoặc HIDE_OR_DELETE',
    });
  }

  const adminId = actor!._id;

  // Step 1: ContentReport.findById(reportId) -> reportObject()
  const report = await ContentReport.findById(reportId);
  if (!report) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy báo cáo',
    });
  }

  if (report.status !== 'PENDING') {
    throw new ServiceError(400, {
      success: false,
      message: 'Báo cáo này đã được xử lý trước đó',
    });
  }

  // Alt [Action == 'DISMISS']
  if (action === 'DISMISS') {
    // ContentReport.updateStatus(reportId, status='DISMISSED') -> updatedReport()
    const updatedReport = await ContentReport.updateStatus(
      reportId,
      'DISMISSED',
      adminId,
    );

    return {
      success: true,
      message: 'Đã bỏ qua báo cáo',
      data: updatedReport,
    };
  }

  // Alt [Action == 'HIDE_OR_DELETE']
  const hideDeleteAction: 'HIDE' | 'DELETE' =
    moderationAction === 'DELETE' ? 'DELETE' : 'HIDE';

  // CourseDiscussion.hideOrDeleteContent(reportObject.targetId) -> contentRemoved()
  if (report.targetType === 'DISCUSSION') {
    await CourseDiscussion.hideOrDeleteContent(
      report.targetId,
      hideDeleteAction,
    );
  } else if (report.targetType === 'REVIEW') {
    await CourseReview.hideOrDeleteContent(report.targetId, hideDeleteAction);
  }

  // ContentReport.updateStatus(reportId, status='RESOLVED') -> updatedReport()
  const updatedReport = await ContentReport.updateStatus(
    reportId,
    'RESOLVED',
    adminId,
    hideDeleteAction,
  );

  // User.incrementViolationCountAndWarn(offendingUserId) -> violationCount()
  const violationCount = await User.incrementViolationCountAndWarn(
    report.offendingUserId,
  );

  // Gửi cảnh báo tới tài khoản vi phạm
  const actionLabel =
    hideDeleteAction === 'DELETE' ? 'bị xóa vĩnh viễn' : 'bị ẩn';
  const contentTypeLabel =
    report.targetType === 'DISCUSSION'
      ? 'bình luận thảo luận'
      : 'đánh giá khóa học';

  await Notification.create({
    recipientId: report.offendingUserId,
    senderId: adminId,
    type: 'CONTENT_WARNING',
    title: 'Cảnh báo vi phạm nội dung',
    message: `Nội dung ${contentTypeLabel} của bạn đã ${actionLabel} do vi phạm tiêu chuẩn cộng đồng. Lý do: ${report.reason}. Đây là lần vi phạm thứ ${violationCount}.`,
    courseId: null,
  });

  let accountLocked = false;

  // Alt [Violation Count > 3 (Repeat Spammer)]
  if (violationCount > 3) {
    // User.lockAccountTemporarily(offendingUserId, days) -> accountLocked()
    await User.lockAccountTemporarily(report.offendingUserId, 7);
    accountLocked = true;

    await Notification.create({
      recipientId: report.offendingUserId,
      senderId: adminId,
      type: 'ACCOUNT_LOCKED',
      title: 'Tài khoản bị tạm khóa',
      message: `Tài khoản của bạn đã bị tạm khóa 7 ngày do vi phạm tiêu chuẩn cộng đồng quá ${violationCount} lần.`,
      courseId: null,
    });
  }

  // 200 OK (Content moderated and warning issued)
  return {
    success: true,
    message: 'Đã kiểm duyệt nội dung và gửi cảnh báo',
    data: {
      report: updatedReport,
      violationCount,
      accountLocked,
    },
  };
}

export async function submitReport(
  actor: IUser | undefined,
  input: Record<string, any>,
) {
  const { targetType, targetId, reason, details } = input;

  if (!targetType || !['DISCUSSION', 'REVIEW'].includes(targetType)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Loại nội dung không hợp lệ',
    });
  }

  if (!targetId || !mongoose.Types.ObjectId.isValid(targetId as string)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID nội dung không hợp lệ',
    });
  }

  if (!reason) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng chọn lý do báo cáo',
    });
  }

  const reporterId = actor!._id;

  // Check if already reported by this user
  const existingReport = await ContentReport.findOne({
    targetType,
    targetId: new mongoose.Types.ObjectId(targetId as string),
    reportedBy: reporterId,
    status: 'PENDING',
  });

  if (existingReport) {
    throw new ServiceError(409, {
      success: false,
      message: 'Bạn đã báo cáo nội dung này rồi',
    });
  }

  // Find the offending user
  let offendingUserId: mongoose.Types.ObjectId;

  if (targetType === 'DISCUSSION') {
    const discussion = await CourseDiscussion.findById(targetId as string);
    if (!discussion) {
      throw new ServiceError(404, {
        success: false,
        message: 'Không tìm thấy nội dung',
      });
    }
    offendingUserId = discussion.userId;
  } else {
    const review = await CourseReview.findById(targetId as string);
    if (!review) {
      throw new ServiceError(404, {
        success: false,
        message: 'Không tìm thấy nội dung',
      });
    }
    offendingUserId = review.userId;
  }

  // Cannot report own content
  if (offendingUserId.toString() === reporterId.toString()) {
    throw new ServiceError(400, {
      success: false,
      message: 'Bạn không thể báo cáo nội dung của chính mình',
    });
  }

  const report = await ContentReport.create({
    targetType,
    targetId: new mongoose.Types.ObjectId(targetId as string),
    offendingUserId,
    reportedBy: reporterId,
    reason,
    details: details || null,
  });

  return {
    success: true,
    message: 'Đã gửi báo cáo thành công. Quản trị viên sẽ xem xét sớm nhất.',
    data: report,
  };
}

export async function lockAccount(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  const targetUserId = params.userId as string;
  const { days = 7 } = input;

  if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID người dùng không hợp lệ',
    });
  }

  const user = await User.findById(targetUserId);
  if (!user) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy người dùng',
    });
  }

  if (user.role === 'ADMIN') {
    throw new ServiceError(403, {
      success: false,
      message: 'Không thể khóa tài khoản Admin',
    });
  }

  const lockedUser = await User.lockAccountTemporarily(targetUserId, days);

  if (lockedUser) {
    await Notification.create({
      recipientId: new mongoose.Types.ObjectId(targetUserId),
      senderId: actor!._id,
      type: 'ACCOUNT_LOCKED',
      title: 'Tài khoản bị tạm khóa',
      message: `Tài khoản của bạn đã bị tạm khóa ${days} ngày do vi phạm tiêu chuẩn cộng đồng.`,
      courseId: null,
    });
  }

  return {
    success: true,
    message: `Đã khóa tài khoản ${days} ngày`,
    data: lockedUser,
  };
}
