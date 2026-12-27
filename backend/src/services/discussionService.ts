import mongoose from 'mongoose';

import { CourseDiscussion } from '../models/CourseDiscussion';

import { Notification } from '../models/Notification';

import { Course, ICourse } from '../models/Course';

import type { ParsedQs } from 'qs';
import Order from '../models/Order';
import type { IUser } from '../models/User';
import { ServiceError } from '../utils/ServiceError';

export interface FormattedUser {
  _id: string;
  fullName: string;
  email: string;
  avatarUrl?: string;
  role: string;
}

export interface FormattedDiscussionReply {
  _id: string;
  courseId: string;
  lectureId: string;
  userId: FormattedUser;
  parentId?: string | null;
  content: string;
  upvoteCount: number;
  isPinned: boolean;
  isAuthor: boolean;
  isInstructor: boolean;
  isUpvoted: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface FormattedDiscussionQuestion {
  _id: string;
  courseId: string;
  lectureId: string;
  userId: FormattedUser;
  parentId?: string | null;
  content: string;
  upvoteCount: number;
  isPinned: boolean;
  isAuthor: boolean;
  isInstructor: boolean;
  isUpvoted: boolean;
  replies: FormattedDiscussionReply[];
  repliesCount: number;
  createdAt: Date | string;
  updatedAt: Date | string;
}

/**
 * Tìm khóa học chứa lectureId hoặc theo courseId truyền kèm
 */
async function findCourseByLectureOrId(
  lectureId: string,
  courseIdQuery?: string,
): Promise<{ course: ICourse | null; lectureTitle: string }> {
  let course: ICourse | null = null;
  let lectureTitle = 'Bài giảng';

  if (mongoose.Types.ObjectId.isValid(lectureId)) {
    course = await Course.findOne({
      'sections.lectures._id': lectureId,
      isDeleted: false,
    });
  }

  if (
    !course &&
    courseIdQuery &&
    mongoose.Types.ObjectId.isValid(courseIdQuery)
  ) {
    course = await Course.findById(courseIdQuery);
  }

  if (course && course.sections) {
    for (const section of course.sections) {
      const found = section.lectures?.find(
        (l) => l._id && l._id.toString() === lectureId,
      );
      if (found) {
        lectureTitle = found.title;
        break;
      }
    }
  }

  return { course, lectureTitle };
}

/**
 * Kiểm tra quyền hạn truy cập thảo luận:
 * - Học viên đã ghi danh (Order PAID)
 * - Giảng viên sở hữu khóa học
 * - Quản trị viên (ADMIN)
 */
async function checkDiscussionAccess(
  userId: string,
  userRole: string,
  course: ICourse,
): Promise<{
  hasAccess: boolean;
  isInstructor: boolean;
  isAdmin: boolean;
  isEnrolled: boolean;
}> {
  const isAdmin = userRole === 'ADMIN';
  const isInstructor = Boolean(
    course.instructorId && course.instructorId.toString() === userId.toString(),
  );

  let isEnrolled = false;
  if (!isAdmin && !isInstructor) {
    const paidOrder = await Order.findOne({
      userId,
      courseId: course._id,
      status: 'PAID',
    });
    isEnrolled = Boolean(paidOrder);
  }

  return {
    hasAccess: isAdmin || isInstructor || isEnrolled,
    isInstructor,
    isAdmin,
    isEnrolled,
  };
}
export async function createLectureDiscussion(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  filters: ParsedQs,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập để gửi câu hỏi thảo luận.',
    });
  }

  const lectureId = String(params.id);
  const content = (input.content || '').toString().trim();
  const courseIdBody = input.courseId || filters.courseId;

  // alt: [Content Empty] -> 400 Bad Request (Content is required)
  if (!content) {
    throw new ServiceError(400, {
      success: false,
      message: 'Content is required',
    });
  }

  const { course, lectureTitle } = await findCourseByLectureOrId(
    lectureId,
    courseIdBody ? String(courseIdBody) : undefined,
  );

  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy bài giảng hoặc khóa học tương ứng.',
    });
  }

  const userId = String(actor._id);
  const { hasAccess } = await checkDiscussionAccess(userId, actor.role, course);

  // PreCondition 1: Chỉ những người có trong khóa học này mới được xem/gửi
  if (!hasAccess) {
    throw new ServiceError(403, {
      success: false,
      message:
        'Chỉ học viên đã ghi danh hoặc giảng viên của khóa học mới có quyền tham gia thảo luận.',
    });
  }

  // alt: [Valid Input] -> createComment(userId, courseId, lectureId, content, parentId = null)
  const newDiscussion = await CourseDiscussion.createComment(
    userId,
    course._id,
    lectureId,
    content,
    null,
  );

  // Send notification (New question in lecture) đến giảng viên
  if (course.instructorId && course.instructorId.toString() !== userId) {
    await Notification.create({
      recipientId: course.instructorId,
      senderId: userId,
      courseId: course._id,
      lectureId: new mongoose.Types.ObjectId(lectureId),
      discussionId: newDiscussion._id,
      type: 'NEW_QUESTION',
      title: 'Câu hỏi mới trong bài giảng',
      message: `${actor.fullName || 'Một học viên'} đã đặt câu hỏi thảo luận trong bài "${lectureTitle}" của khóa học "${course.title}".`,
    });
  }

  const populatedDiscussion = await CourseDiscussion.findById(
    newDiscussion._id,
  ).populate('userId', 'fullName email avatarUrl role');

  // 201 Created (newDiscussion)
  return {
    success: true,
    message: 'Gửi câu hỏi thảo luận thành công.',
    data: populatedDiscussion,
  };
}

export async function createDiscussionReply(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập để phản hồi thảo luận.',
    });
  }

  const parentDiscussionId = String(params.id);
  const content = (input.content || '').toString().trim();

  // alt: [Empty or Discussion Not Found] -> 400 Bad Request (Invalid reply or discussion not found)
  if (!content || !mongoose.Types.ObjectId.isValid(parentDiscussionId)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Invalid reply or discussion not found',
    });
  }

  const parentDiscussion = await CourseDiscussion.findById(parentDiscussionId);
  if (!parentDiscussion) {
    throw new ServiceError(400, {
      success: false,
      message: 'Invalid reply or discussion not found',
    });
  }

  const course = await Course.findById(parentDiscussion.courseId);
  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học tương ứng.',
    });
  }

  const userId = String(actor._id);
  const { hasAccess, isInstructor } = await checkDiscussionAccess(
    userId,
    actor.role,
    course,
  );

  // PreCondition 1: Chỉ những người trong khóa học mới có quyền phản hồi
  if (!hasAccess) {
    throw new ServiceError(403, {
      success: false,
      message:
        'Chỉ học viên đã ghi danh hoặc giảng viên của khóa học mới có quyền phản hồi thảo luận.',
    });
  }

  // alt: [Valid Reply] -> createReply(instructorId, courseId, lectureId, content, parentId = id)
  const replyObject = await CourseDiscussion.createReply(
    userId,
    course._id,
    parentDiscussion.lectureId,
    content,
    parentDiscussion._id,
  );

  // Send notification (New reply to your question) cho người đặt câu hỏi gốc
  const recipientId = parentDiscussion.userId.toString();
  if (recipientId !== userId) {
    await Notification.create({
      recipientId: parentDiscussion.userId,
      senderId: userId,
      courseId: course._id,
      lectureId: parentDiscussion.lectureId,
      discussionId: replyObject._id,
      type: 'NEW_REPLY',
      title: 'Phản hồi mới cho câu hỏi của bạn',
      message: `${isInstructor ? 'Giảng viên' : actor.fullName || 'Một học viên'} đã trả lời câu hỏi của bạn trong khóa học "${course.title}".`,
    });
  }

  const populatedReply = await CourseDiscussion.findById(
    replyObject._id,
  ).populate('userId', 'fullName email avatarUrl role');

  // 201 Created (replyObject)
  return {
    success: true,
    message: 'Gửi phản hồi thành công.',
    data: populatedReply,
  };
}

export async function pinOfficialAnswer(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập để thực hiện hành động này.',
    });
  }

  const replyId = String(params.replyId);
  if (!mongoose.Types.ObjectId.isValid(replyId)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã phản hồi không hợp lệ.',
    });
  }

  const discussion = await CourseDiscussion.findById(replyId);
  if (!discussion) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy câu hỏi hoặc câu trả lời.',
    });
  }

  const course = await Course.findById(discussion.courseId);
  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học.',
    });
  }

  const userId = String(actor._id);
  const { isInstructor, isAdmin } = await checkDiscussionAccess(
    userId,
    actor.role,
    course,
  );

  // PreCondition 2: Chỉ Giảng viên chủ sở hữu khóa học (hoặc Admin) mới có quyền ghim câu trả lời chính thức
  if (!isInstructor && !isAdmin) {
    throw new ServiceError(403, {
      success: false,
      message:
        'Chỉ giảng viên sở hữu khóa học mới có quyền ghim câu trả lời chính thức.',
    });
  }

  // Toggle hoặc set isPinned
  const targetPin =
    input.isPinned !== undefined
      ? Boolean(input.isPinned)
      : !discussion.isPinned;

  // updatePinStatus(replyId, isPinned = true)
  const pinnedDiscussion = await CourseDiscussion.updatePinStatus(
    replyId,
    targetPin,
  );

  // Thông báo cho tác giả của câu trả lời nếu được giảng viên ghim
  if (targetPin && discussion.userId.toString() !== userId) {
    await Notification.create({
      recipientId: discussion.userId,
      senderId: userId,
      courseId: course._id,
      lectureId: discussion.lectureId,
      discussionId: discussion._id,
      type: 'OFFICIAL_ANSWER_PINNED',
      title: 'Câu trả lời của bạn đã được ghim!',
      message: `Giảng viên đã ghim câu trả lời của bạn làm câu trả lời chính thức trong khóa học "${course.title}".`,
    });
  }

  // 200 OK (Pinned as official answer)
  return {
    success: true,
    message: targetPin ? 'Pinned as official answer' : 'Đã bỏ ghim câu trả lời',
    data: pinnedDiscussion,
  };
}

export async function getLectureDiscussions(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  filters: ParsedQs,
) {
  if (!actor) {
    throw new ServiceError(401, {
      success: false,
      isEnrolled: false,
      message: 'Vui lòng đăng nhập để xem thảo luận.',
    });
  }

  const lectureId = String(params.id);
  const courseIdQuery = filters.courseId ? String(filters.courseId) : undefined;

  const { course } = await findCourseByLectureOrId(lectureId, courseIdQuery);
  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy bài giảng hoặc khóa học.',
    });
  }

  const userId = String(actor._id);
  const { hasAccess, isInstructor, isAdmin, isEnrolled } =
    await checkDiscussionAccess(userId, actor.role, course);

  // PreCondition 3: Từng khóa học sẽ có mục này và chỉ những người có trong khóa học này mới xem được
  if (!hasAccess) {
    throw new ServiceError(403, {
      success: false,
      isEnrolled: false,
      message:
        'Chỉ học viên đã ghi danh hoặc giảng viên của khóa học mới có quyền truy cập thảo luận.',
    });
  }

  // Lấy tất cả câu hỏi gốc (parentId: null) của bài giảng (lọc bỏ nội dung vi phạm bị ẩn/xóa -
  const questions = await CourseDiscussion.find({
    lectureId,
    parentId: null,
    status: { $nin: ['HIDDEN', 'DELETED'] },
  })
    .sort({ isPinned: -1, createdAt: -1 })
    .populate('userId', 'fullName email avatarUrl role')
    .lean();

  const questionIds = questions.map((q) => q._id);

  // Lấy toàn bộ phản hồi của các câu hỏi trên (lọc bỏ nội dung vi phạm bị ẩn/xóa -
  const replies = await CourseDiscussion.find({
    parentId: { $in: questionIds },
    status: { $nin: ['HIDDEN', 'DELETED'] },
  })
    .sort({ isPinned: -1, createdAt: 1 })
    .populate('userId', 'fullName email avatarUrl role')
    .lean();

  // Nhóm phản hồi theo parentId
  const repliesByParent = new Map<string, FormattedDiscussionReply[]>();
  replies.forEach((rep) => {
    const pId = rep.parentId ? rep.parentId.toString() : '';
    if (!repliesByParent.has(pId)) {
      repliesByParent.set(pId, []);
    }

    const repUser = rep.userId as unknown as FormattedUser;
    const repUserIdStr = repUser?._id ? repUser._id.toString() : '';

    repliesByParent.get(pId)!.push({
      _id: rep._id.toString(),
      courseId: rep.courseId.toString(),
      lectureId: rep.lectureId.toString(),
      userId: repUser,
      parentId: rep.parentId ? rep.parentId.toString() : null,
      content: rep.content,
      upvoteCount: rep.upvoteCount || 0,
      isPinned: rep.isPinned || false,
      isAuthor: repUserIdStr === userId,
      isInstructor:
        Boolean(course.instructorId) &&
        repUserIdStr === course.instructorId?.toString(),
      isUpvoted:
        rep.upvotedUsers?.some((u) => u.toString() === userId) || false,
      createdAt: rep.createdAt,
      updatedAt: rep.updatedAt,
    });
  });

  // Kết hợp cấu trúc lồng nhau (nested threaded discussions)
  const formattedQuestions: FormattedDiscussionQuestion[] = questions.map(
    (q) => {
      const qId = q._id.toString();
      const qReplies = repliesByParent.get(qId) || [];
      const qUser = q.userId as unknown as FormattedUser;
      const qUserIdStr = qUser?._id ? qUser._id.toString() : '';

      return {
        _id: qId,
        courseId: q.courseId.toString(),
        lectureId: q.lectureId.toString(),
        userId: qUser,
        parentId: null,
        content: q.content,
        upvoteCount: q.upvoteCount || 0,
        isPinned: q.isPinned || false,
        isAuthor: qUserIdStr === userId,
        isInstructor:
          Boolean(course.instructorId) &&
          qUserIdStr === course.instructorId?.toString(),
        isUpvoted:
          q.upvotedUsers?.some((u) => u.toString() === userId) || false,
        replies: qReplies,
        repliesCount: qReplies.length,
        createdAt: q.createdAt,
        updatedAt: q.updatedAt,
      };
    },
  );

  return {
    success: true,
    data: formattedQuestions,
    meta: {
      totalQuestions: questions.length,
      totalReplies: replies.length,
      isCourseInstructor: isInstructor,
      isAdmin,
      isEnrolled,
    },
  };
}

export async function toggleUpvoteDiscussion(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  if (!actor) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập để thích thảo luận.',
    });
  }

  const id = String(params.id);
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã thảo luận không hợp lệ.',
    });
  }

  const discussion = await CourseDiscussion.findById(id);
  if (!discussion) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy thảo luận.',
    });
  }

  const userId = actor._id as mongoose.Types.ObjectId;
  const hasUpvoted = discussion.upvotedUsers.some(
    (u) => u.toString() === userId.toString(),
  );

  if (hasUpvoted) {
    discussion.upvotedUsers = discussion.upvotedUsers.filter(
      (u) => u.toString() !== userId.toString(),
    );
    discussion.upvoteCount = Math.max(0, discussion.upvoteCount - 1);
  } else {
    discussion.upvotedUsers.push(userId);
    discussion.upvoteCount += 1;
  }

  await discussion.save();

  return {
    success: true,
    data: {
      upvoteCount: discussion.upvoteCount,
      isUpvoted: !hasUpvoted,
    },
  };
}

export async function deleteDiscussion(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  if (!actor) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập để xóa thảo luận.',
    });
  }

  const id = String(params.id);
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã thảo luận không hợp lệ.',
    });
  }

  const discussion = await CourseDiscussion.findById(id);
  if (!discussion) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy thảo luận cần xóa.',
    });
  }

  const course = await Course.findById(discussion.courseId);
  const userId = String(actor._id);

  const isAuthor = discussion.userId.toString() === userId;
  const isInstructor = Boolean(
    course && course.instructorId && course.instructorId.toString() === userId,
  );
  const isAdmin = actor.role === 'ADMIN';

  if (!isAuthor && !isInstructor && !isAdmin) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền xóa thảo luận này.',
    });
  }

  // Nếu xóa câu hỏi gốc, xóa luôn các câu trả lời kèm theo
  if (!discussion.parentId) {
    await CourseDiscussion.deleteMany({ parentId: discussion._id });
  }

  await CourseDiscussion.findByIdAndDelete(id);

  return {
    success: true,
    message: 'Đã xóa thảo luận thành công.',
  };
}

export async function getUserNotifications(actor: IUser | undefined) {
  if (!actor) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập để xem thông báo.',
    });
  }

  const userId = actor._id;
  const notifications = await Notification.find({ recipientId: userId })
    .sort({ createdAt: -1 })
    .limit(30)
    .populate('senderId', 'fullName avatarUrl role')
    .populate('courseId', 'title slug thumbnailUrl')
    .lean();

  const unreadCount = await Notification.countDocuments({
    recipientId: userId,
    isRead: false,
  });

  return {
    success: true,
    data: notifications,
    unreadCount,
  };
}

export async function markNotificationAsRead(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa đăng nhập' });
  }

  const id = String(params.id);
  await Notification.findOneAndUpdate(
    { _id: id, recipientId: actor._id },
    { $set: { isRead: true } },
  );

  return { success: true, message: 'Đã đánh dấu đã đọc' };
}

export async function markAllNotificationsAsRead(actor: IUser | undefined) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa đăng nhập' });
  }

  await Notification.updateMany(
    { recipientId: actor._id, isRead: false },
    { $set: { isRead: true } },
  );

  return { success: true, message: 'Đã đánh dấu đọc tất cả thông báo' };
}
