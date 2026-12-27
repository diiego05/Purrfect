import mongoose from 'mongoose';
import { Course } from '../models/Course';
import { Notification } from '../models/Notification';
import { Order } from '../models/Order';
import type { IUser } from '../models/User';
import { UserInteraction } from '../models/UserInteraction';
import { ServiceError } from '../utils/ServiceError';

const MAX_TITLE_LENGTH = 120;
const MAX_MESSAGE_LENGTH = 3000;
const INSERT_BATCH_SIZE = 1000;

export async function sendCourseAnnouncement(
  actor: IUser | undefined,
  input: { courseId?: unknown; title?: unknown; message?: unknown },
) {
  if (!actor) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập.',
    });
  }

  const courseId = String(input?.courseId || '');
  const title = typeof input?.title === 'string' ? input.title.trim() : '';
  const message =
    typeof input?.message === 'string' ? input.message.trim() : '';

  if (!mongoose.Types.ObjectId.isValid(courseId)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng chọn khóa học hợp lệ.',
    });
  }
  if (!title || title.length > MAX_TITLE_LENGTH) {
    throw new ServiceError(400, {
      success: false,
      message: `Tiêu đề thông báo phải có từ 1 đến ${MAX_TITLE_LENGTH} ký tự.`,
    });
  }
  if (!message || message.length > MAX_MESSAGE_LENGTH) {
    throw new ServiceError(400, {
      success: false,
      message: `Nội dung thông báo phải có từ 1 đến ${MAX_MESSAGE_LENGTH} ký tự.`,
    });
  }

  const course = await Course.findById(courseId).select(
    '_id instructorId title status isDeleted',
  );
  if (!course || course.isDeleted) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học.',
    });
  }
  if (
    actor.role !== 'ADMIN' &&
    String(course.instructorId) !== String(actor._id)
  ) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền gửi thông báo cho khóa học này.',
    });
  }
  if (course.status !== 'PUBLISHED') {
    throw new ServiceError(400, {
      success: false,
      message: 'Chỉ có thể gửi thông báo cho khóa học đã xuất bản.',
    });
  }

  const courseObjectId = new mongoose.Types.ObjectId(courseId);
  const [paidOrPendingOrderUserIds, enrolledInteractionUserIds] =
    await Promise.all([
      Order.distinct('userId', {
        courseId: courseObjectId,
        status: { $in: ['PAID', 'REFUND_PENDING'] },
      }),
      UserInteraction.distinct('userId', {
        courseId: courseObjectId,
        actionType: 'ENROLL',
      }),
    ]);

  const senderId = String(actor._id);
  const recipientIds = Array.from(
    new Set(
      [...paidOrPendingOrderUserIds, ...enrolledInteractionUserIds]
        .map(String)
        .filter((id) => id !== senderId),
    ),
  );

  if (recipientIds.length === 0) {
    return {
      success: true,
      message: 'Khóa học chưa có học viên ghi danh để nhận thông báo.',
      recipientCount: 0,
    };
  }

  for (let start = 0; start < recipientIds.length; start += INSERT_BATCH_SIZE) {
    const batch = recipientIds.slice(start, start + INSERT_BATCH_SIZE);
    await Notification.insertMany(
      batch.map((recipientId) => ({
        recipientId: new mongoose.Types.ObjectId(recipientId),
        senderId: actor!._id,
        courseId: course._id,
        type: 'COURSE_ANNOUNCEMENT',
        title,
        message,
        isRead: false,
      })),
    );
  }

  return {
    success: true,
    message: `Đã gửi thông báo đến ${recipientIds.length} học viên của khóa học “${course.title}”.`,
    recipientCount: recipientIds.length,
  };
}
