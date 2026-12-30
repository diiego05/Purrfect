import mongoose from 'mongoose';

import { InstructorApplication } from '../models/InstructorApplication';

import { User } from '../models/User';

import type { ParsedQs } from 'qs';
import { Notification } from '../models/Notification';
import type { IUser } from '../models/User';
import { ServiceError } from '../utils/ServiceError';

const formatUrl = (url?: string): string => {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
};
export async function submitApplication(
  actor: IUser | undefined,
  input: Record<string, any>,
) {
  const userId = actor!._id;
  const {
    fullName,
    email,
    phoneNumber,
    expertise,
    experienceYears,
    bio,
    teachingTopics,
    portfolioUrl,
    cvUrl,
  } = input;

  const userEmail = (email || actor?.email || '').trim().toLowerCase();
  const finalFullName = (fullName || actor?.fullName || '').trim();
  const finalPhone = (phoneNumber || actor?.phoneNumber || '').trim();
  const finalExpertise = (expertise || '').trim();
  const years = experienceYears === undefined ? 0 : experienceYears;
  if (!Number.isInteger(years) || years < 0 || years > 50) {
    throw new ServiceError(400, {
      success: false,
      message: 'Số năm kinh nghiệm phải là số nguyên từ 0 đến 50.',
    });
  }

  if (!finalFullName || !userEmail || !finalPhone || !finalExpertise) {
    throw new ServiceError(400, {
      success: false,
      message:
        'Vui lòng điền đầy đủ các thông tin bắt buộc: Họ tên, Số điện thoại và Lĩnh vực chuyên môn.',
    });
  }

  if (actor?.role === 'INSTRUCTOR' || actor?.role === 'ADMIN') {
    throw new ServiceError(400, {
      success: false,
      message: 'Tài khoản của bạn đã có quyền Giảng viên hoặc Quản trị viên.',
    });
  }

  const cleanPortfolio = formatUrl(portfolioUrl);
  const cleanCv = formatUrl(cvUrl);

  // Kiểm tra xem đã có đơn PENDING chưa
  const existing = await InstructorApplication.findOne({
    userId,
    status: 'PENDING',
  });

  const applicationId = input.applicationId;
  if (
    existing
      ? applicationId !== String(existing._id)
      : applicationId !== undefined
  ) {
    throw new ServiceError(409, {
      success: false,
      message: 'Hồ sơ đã thay đổi. Vui lòng tải lại trang trước khi cập nhật.',
    });
  }
  let application;
  if (existing) {
    // Cập nhật đơn đang chờ
    existing.fullName = finalFullName;
    existing.email = userEmail;
    existing.phoneNumber = finalPhone;
    existing.expertise = finalExpertise;
    existing.experienceYears = years;
    existing.bio = (bio || '').trim();
    if (teachingTopics !== undefined)
      existing.teachingTopics = (teachingTopics || '').trim();
    if (portfolioUrl !== undefined) existing.portfolioUrl = cleanPortfolio;
    if (cvUrl !== undefined) existing.cvUrl = cleanCv;
    existing.$where = { status: 'PENDING', userId };
    application = await existing.save();
  } else {
    application = await InstructorApplication.create({
      userId,
      fullName: finalFullName,
      email: userEmail,
      phoneNumber: finalPhone,
      expertise: finalExpertise,
      experienceYears: years,
      bio: (bio || '').trim(),
      teachingTopics: (teachingTopics || '').trim(),
      portfolioUrl: cleanPortfolio,
      cvUrl: cleanCv,
      status: 'PENDING',
    });
  }

  // Gửi thông báo đến tất cả các tài khoản Admin
  const admins = await User.find({ role: 'ADMIN', status: 'ACTIVE' });
  const notificationPromises = admins.map((admin) =>
    Notification.create({
      recipientId: admin._id,
      senderId: userId,
      type: 'NEW_INSTRUCTOR_APPLICATION',
      title: 'Đơn đăng ký Giảng viên mới',
      message: `Học viên ${fullName} (${email}) vừa nộp đơn đăng ký làm Giảng viên lĩnh vực: ${expertise}.`,
      courseId: null,
    }),
  );
  await Promise.allSettled(notificationPromises);

  return {
    success: true,
    message:
      'Gửi đơn đăng ký làm giảng viên thành công! Ban quản trị sẽ xét duyệt sớm nhất.',
    data: application,
  };
}

export async function getMyApplication(actor: IUser | undefined) {
  const userId = actor!._id;
  const application = await InstructorApplication.findOne({ userId }).sort({
    createdAt: -1,
  });

  return {
    success: true,
    data: application || null,
  };
}

export async function getApplications(filters: ParsedQs) {
  const statusFilter = filters.status as string | undefined;
  const search = filters.search as string | undefined;
  const pageStr = (filters.page as string) || '1';
  const limitStr = (filters.limit as string) || '20';

  const filter: Record<string, unknown> = {};
  if (statusFilter && statusFilter !== 'all') {
    filter.status = statusFilter.toUpperCase();
  }
  if (typeof search === 'string' && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const reg = new RegExp(escaped, 'i');
    filter.$or = [
      { fullName: reg },
      { email: reg },
      { phoneNumber: reg },
      { expertise: reg },
    ];
  }

  const pageNum = Math.max(1, Number.parseInt(pageStr, 10) || 1);
  const limitNum = Math.min(
    50,
    Math.max(1, Number.parseInt(limitStr, 10) || 20),
  );
  const skip = (pageNum - 1) * limitNum;

  const [applications, total, pendingCount, approvedCount, rejectedCount] =
    await Promise.all([
      InstructorApplication.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate('userId', 'fullName email avatarUrl role')
        .populate('reviewedBy', 'fullName email avatarUrl'),
      InstructorApplication.countDocuments(filter),
      InstructorApplication.countDocuments({ status: 'PENDING' }),
      InstructorApplication.countDocuments({ status: 'APPROVED' }),
      InstructorApplication.countDocuments({ status: 'REJECTED' }),
    ]);

  return {
    success: true,
    data: {
      applications,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
      },
      summary: {
        total: pendingCount + approvedCount + rejectedCount,
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount,
      },
    },
  };
}

export async function approveApplication(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  const applicationId = params.id as string;
  const adminId = actor!._id;

  if (!mongoose.Types.ObjectId.isValid(applicationId)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID đơn đăng ký không hợp lệ',
    });
  }

  const application = await InstructorApplication.findById(applicationId);
  if (!application) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy đơn đăng ký',
    });
  }

  if (application.status === 'APPROVED') {
    throw new ServiceError(400, {
      success: false,
      message: 'Đơn này đã được duyệt trước đó',
    });
  }

  // Cập nhật trạng thái đơn
  application.status = 'APPROVED';
  application.reviewedBy = adminId;
  application.reviewedAt = new Date();
  application.rejectionReason = null;
  await application.save();

  // Nâng quyền tài khoản người dùng thành INSTRUCTOR
  await User.findByIdAndUpdate(application.userId, {
    $set: { role: 'INSTRUCTOR' },
  });

  // Gửi thông báo chúc mừng tới người dùng
  await Notification.create({
    recipientId: application.userId,
    senderId: adminId,
    type: 'INSTRUCTOR_APPLICATION_APPROVED',
    title: 'Chúc mừng! Đơn đăng ký Giảng viên đã được duyệt',
    message:
      'Hồ sơ đăng ký Giảng viên của bạn đã được Quản trị viên phê duyệt thành công. Giờ đây bạn đã có quyền truy cập Bảng điều khiển Giảng viên để tạo và xuất bản khóa học mới.',
    courseId: null,
  });

  return {
    success: true,
    message: `Đã phê duyệt thành công! Tài khoản ${application.fullName} đã được cấp quyền Giảng viên.`,
    data: application,
  };
}

export async function rejectApplication(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  const applicationId = params.id as string;
  const adminId = actor!._id;
  const { reason } = input;

  if (!mongoose.Types.ObjectId.isValid(applicationId)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID đơn đăng ký không hợp lệ',
    });
  }

  const application = await InstructorApplication.findById(applicationId);
  if (!application) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy đơn đăng ký',
    });
  }

  application.status = 'REJECTED';
  application.reviewedBy = adminId;
  application.reviewedAt = new Date();
  application.rejectionReason = (
    reason || 'Hồ sơ chưa đáp ứng yêu cầu chuyên môn hiện tại.'
  ).trim();
  await application.save();

  // Gửi thông báo cho người dùng
  await Notification.create({
    recipientId: application.userId,
    senderId: adminId,
    type: 'INSTRUCTOR_APPLICATION_REJECTED',
    title: 'Thông báo về đơn đăng ký Giảng viên',
    message: `Đơn đăng ký Giảng viên của bạn chưa được phê duyệt. Lý do: ${application.rejectionReason}. Bạn có thể cập nhật lại hồ sơ và nộp lại sau.`,
    courseId: null,
  });

  return {
    success: true,
    message: 'Đã từ chối đơn đăng ký',
    data: application,
  };
}
