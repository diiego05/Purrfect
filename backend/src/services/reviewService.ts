import mongoose from 'mongoose';

import CourseReview, { ReviewReplyRole } from '../models/CourseReview';

import { Course } from '../models/Course';

import { Order } from '../models/Order';

import type { ParsedQs } from 'qs';
import Notification from '../models/Notification';
import type { IUser } from '../models/User';
import { ServiceError } from '../utils/ServiceError';

export async function replyToReview(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập để thực hiện phản hồi.',
    });
  }

  const reviewId = String(params.id);
  const rawReply = input.instructorReply ?? input.reply ?? input.content;
  const instructorReply = typeof rawReply === 'string' ? rawReply.trim() : '';

  // alt [Reply Content Empty] -> 400 Bad Request (Reply content cannot be empty)
  if (!instructorReply) {
    throw new ServiceError(400, {
      success: false,
      message: 'Nội dung phản hồi không được để trống',
    });
  }

  if (!mongoose.Types.ObjectId.isValid(reviewId)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã đánh giá không hợp lệ.',
    });
  }

  // findById(reviewId) -> reviewObject()
  const reviewObject = await CourseReview.findById(reviewId);

  // alt [Review Not Found or Not Course Owner] -> 403 Forbidden
  if (!reviewObject) {
    throw new ServiceError(403, {
      success: false,
      message: 'Not authorized to reply to this review',
    });
  }

  const isAdmin = actor.role === 'ADMIN';
  const isOwner = isAdmin
    ? true
    : await Course.verifyOwnership(reviewObject.courseId, actor._id);

  if (!isOwner) {
    throw new ServiceError(403, {
      success: false,
      message: 'Not authorized to reply to this review',
    });
  }

  // alt [Authorized Owner] -> saveInstructorReply(reviewId, instructorReply, repliedAt)
  const replyRole: ReviewReplyRole = isAdmin ? 'ADMIN' : 'INSTRUCTOR';
  const repliedAt = new Date();

  const updatedReview = await CourseReview.saveInstructorReply(
    reviewId,
    instructorReply,
    actor._id,
    replyRole,
    repliedAt,
  );

  // Gửi thông báo đến học viên (tác giả đánh giá)
  try {
    if (
      reviewObject.userId &&
      reviewObject.userId.toString() !== actor._id.toString()
    ) {
      const course = await Course.findById(reviewObject.courseId).select(
        'title',
      );
      const roleLabel = replyRole === 'ADMIN' ? 'Quản trị viên' : 'Giảng viên';
      await Notification.create({
        recipientId: reviewObject.userId,
        senderId: actor._id,
        courseId: reviewObject.courseId,
        reviewId: reviewObject._id,
        type: 'NEW_REVIEW_REPLY',
        title: `${roleLabel} đã phản hồi đánh giá của bạn`,
        message: `${actor.fullName || 'Giảng viên'} đã phản hồi nhận xét của bạn về khóa học "${course?.title || 'khóa học'}".`,
        isRead: false,
      });
    }
  } catch (notifErr) {
    console.warn('[ReviewController] Warning sending notification:', notifErr);
  }

  // 200 OK (updatedReview)
  return {
    success: true,
    message: 'Phản hồi đánh giá thành công',
    data: updatedReview,
  };
}

export async function updateReviewReply(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa đăng nhập' });
  }

  const reviewId = String(params.id);
  const rawReply = input.instructorReply ?? input.reply ?? input.content;
  const instructorReply = typeof rawReply === 'string' ? rawReply.trim() : '';

  if (!instructorReply) {
    throw new ServiceError(400, {
      success: false,
      message: 'Nội dung phản hồi không được để trống',
    });
  }

  if (!mongoose.Types.ObjectId.isValid(reviewId)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã đánh giá không hợp lệ',
    });
  }

  const reviewObject = await CourseReview.findById(reviewId);
  if (!reviewObject) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy đánh giá',
    });
  }

  const isAdmin = actor.role === 'ADMIN';
  const isOwner = isAdmin
    ? true
    : await Course.verifyOwnership(reviewObject.courseId, actor._id);

  if (!isOwner) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền chỉnh sửa phản hồi này',
    });
  }

  reviewObject.instructorReply = instructorReply;
  reviewObject.repliedAt = new Date();
  await reviewObject.save();

  const populated = await CourseReview.findById(reviewId)
    .populate('userId', 'fullName email avatarUrl role')
    .populate('repliedBy', 'fullName email avatarUrl role');

  return {
    success: true,
    message: 'Cập nhật phản hồi thành công',
    data: populated,
  };
}

export async function deleteReviewReply(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa đăng nhập' });
  }

  const reviewId = String(params.id);
  if (!mongoose.Types.ObjectId.isValid(reviewId)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã đánh giá không hợp lệ',
    });
  }

  const reviewObject = await CourseReview.findById(reviewId);
  if (!reviewObject) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy đánh giá',
    });
  }

  const isAdmin = actor.role === 'ADMIN';
  const isOwner = isAdmin
    ? true
    : await Course.verifyOwnership(reviewObject.courseId, actor._id);

  if (!isOwner) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền xóa phản hồi này',
    });
  }

  const cleared = await CourseReview.deleteInstructorReply(reviewId);

  return {
    success: true,
    message: 'Đã xóa phản hồi đánh giá',
    data: cleared,
  };
}

export async function getCourseReviews(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  const courseIdParam = String(params.courseId);

  // Cho phép truyền courseId hoặc slug
  let course = null;
  if (mongoose.Types.ObjectId.isValid(courseIdParam)) {
    course = await Course.findById(courseIdParam);
  }
  if (!course) {
    course = await Course.findOne({ slug: courseIdParam });
  }

  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học',
    });
  }

  // Lấy danh sách đánh giá của khóa học (lọc bỏ các đánh giá vi phạm bị ẩn/xóa -
  const reviews = await CourseReview.find({
    courseId: course._id,
    status: { $nin: ['HIDDEN', 'DELETED'] },
  })
    .sort({ createdAt: -1 })
    .populate('userId', 'fullName email avatarUrl role')
    .populate('repliedBy', 'fullName email avatarUrl role')
    .lean();

  // Thống kê phân bố sao
  const totalReviews = reviews.length;
  let sumRating = 0;
  const starCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

  reviews.forEach((r) => {
    const star = Math.min(5, Math.max(1, Math.round(r.rating || 5)));
    starCounts[star as keyof typeof starCounts] =
      (starCounts[star as keyof typeof starCounts] || 0) + 1;
    sumRating += r.rating || 5;
  });

  const averageRating =
    totalReviews > 0 ? Number((sumRating / totalReviews).toFixed(1)) : 0;

  const starPercentages = {
    5: totalReviews > 0 ? Math.round((starCounts[5] / totalReviews) * 100) : 0,
    4: totalReviews > 0 ? Math.round((starCounts[4] / totalReviews) * 100) : 0,
    3: totalReviews > 0 ? Math.round((starCounts[3] / totalReviews) * 100) : 0,
    2: totalReviews > 0 ? Math.round((starCounts[2] / totalReviews) * 100) : 0,
    1: totalReviews > 0 ? Math.round((starCounts[1] / totalReviews) * 100) : 0,
  };

  // Kiểm tra quyền của người dùng hiện tại
  let isEnrolled = false;
  let isCourseOwner = false;
  let myReview = null;

  if (actor) {
    const currentUserId = actor._id.toString();
    isCourseOwner = Boolean(
      actor.role === 'ADMIN' ||
      (course.instructorId && course.instructorId.toString() === currentUserId),
    );

    const paidOrder = await Order.findOne({
      userId: actor._id,
      courseId: course._id,
      status: 'PAID',
    });
    isEnrolled = Boolean(paidOrder || isCourseOwner);

    myReview = reviews.find(
      (r) =>
        r.userId &&
        (typeof r.userId === 'object'
          ? (r.userId as { _id?: unknown })._id?.toString() === currentUserId
          : false),
    );
  }

  return {
    success: true,
    data: {
      reviews,
      stats: {
        averageRating,
        totalReviews,
        starCounts,
        starPercentages,
      },
      userMeta: {
        isEnrolled,
        isCourseOwner,
        hasReviewed: Boolean(myReview),
        myReview,
      },
    },
  };
}

export async function submitCourseReview(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập',
    });
  }

  const courseIdParam = String(params.courseId);
  let course = null;
  if (mongoose.Types.ObjectId.isValid(courseIdParam)) {
    course = await Course.findById(courseIdParam);
  }
  if (!course) {
    course = await Course.findOne({ slug: courseIdParam });
  }

  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học',
    });
  }

  const { rating, comment } = input;
  const numRating = Number(rating);
  const trimmedComment = typeof comment === 'string' ? comment.trim() : '';

  if (!numRating || numRating < 1 || numRating > 5) {
    throw new ServiceError(400, {
      success: false,
      message: 'Điểm đánh giá phải từ 1 đến 5 sao',
    });
  }

  if (!trimmedComment) {
    throw new ServiceError(400, {
      success: false,
      message: 'Nội dung nhận xét không được để trống',
    });
  }

  // Kiểm tra quyền ghi danh
  const isAdmin = actor.role === 'ADMIN';
  const isOwner = course.instructorId?.toString() === actor._id.toString();
  const paidOrder = await Order.findOne({
    userId: actor._id,
    courseId: course._id,
    status: 'PAID',
  });

  if (!isAdmin && !isOwner && !paidOrder) {
    throw new ServiceError(403, {
      success: false,
      message: 'Chỉ học viên đã ghi danh khóa học mới có quyền đánh giá',
    });
  }

  // Tạo hoặc cập nhật đánh giá
  const review = await CourseReview.findOneAndUpdate(
    { courseId: course._id, userId: actor._id },
    {
      $set: {
        rating: numRating,
        comment: trimmedComment,
      },
    },
    { upsert: true, new: true },
  )
    .populate('userId', 'fullName email avatarUrl role')
    .populate('repliedBy', 'fullName email avatarUrl role');

  // Cập nhật lại averageRating của khóa học (loại trừ đánh giá vi phạm -
  const allReviews = await CourseReview.find({
    courseId: course._id,
    status: { $nin: ['HIDDEN', 'DELETED'] },
  });
  const avg =
    allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length;
  await Course.findByIdAndUpdate(course._id, {
    $set: { averageRating: Number(avg.toFixed(1)) },
  });

  return {
    success: true,
    message: 'Gửi đánh giá thành công',
    data: review,
  };
}

export async function getInstructorReviews(
  actor: IUser | undefined,
  filters: ParsedQs,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa đăng nhập' });
  }

  const isAdmin = actor.role === 'ADMIN';
  const isInstructor = actor.role === 'INSTRUCTOR';

  if (!isAdmin && !isInstructor) {
    throw new ServiceError(403, {
      success: false,
      message: 'Chỉ Giảng viên hoặc Quản trị viên mới có quyền truy cập',
    });
  }

  // Lấy danh sách khóa học thuộc sở hữu
  const courseQuery = { instructorId: actor._id, isDeleted: false };

  const courses = await Course.find(courseQuery).select(
    '_id title slug thumbnailUrl averageRating',
  );
  const courseIds = courses.map((c) => c._id);

  // Lọc theo trạng thái phản hồi
  const filter = String(filters.status || 'all');
  const selectedCourseId = filters.courseId ? String(filters.courseId) : null;

  const query: Record<string, unknown> = {
    courseId:
      selectedCourseId && mongoose.Types.ObjectId.isValid(selectedCourseId)
        ? { $in: courseIds.filter((id) => String(id) === selectedCourseId) }
        : { $in: courseIds },
  };

  if (filter === 'unreplied') {
    query.$or = [
      { instructorReply: null },
      { instructorReply: '' },
      { instructorReply: { $exists: false } },
    ];
  } else if (filter === 'replied') {
    query.instructorReply = { $ne: null, $exists: true };
  }

  const reviews = await CourseReview.find(query)
    .sort({ createdAt: -1 })
    .populate('courseId', 'title slug thumbnailUrl')
    .populate('userId', 'fullName email avatarUrl role')
    .populate('repliedBy', 'fullName email avatarUrl role')
    .lean();

  // Thống kê nhanh KPI
  const totalReviewsAll = await CourseReview.countDocuments({
    courseId: { $in: courseIds },
  });
  const unrepliedCount = await CourseReview.countDocuments({
    courseId: { $in: courseIds },
    $or: [
      { instructorReply: null },
      { instructorReply: '' },
      { instructorReply: { $exists: false } },
    ],
  });
  const repliedCount = totalReviewsAll - unrepliedCount;
  const responseRate =
    totalReviewsAll > 0
      ? Math.round((repliedCount / totalReviewsAll) * 100)
      : 100;

  return {
    success: true,
    data: {
      reviews,
      courses,
      summary: {
        totalReviews: totalReviewsAll,
        unrepliedCount,
        repliedCount,
        responseRate,
      },
    },
  };
}
