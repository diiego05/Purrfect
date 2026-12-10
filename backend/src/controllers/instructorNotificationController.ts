import mongoose from 'mongoose';
import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth';
import { Course } from '../models/Course';
import { Notification } from '../models/Notification';
import { Order } from '../models/Order';
import { UserInteraction } from '../models/UserInteraction';

const MAX_TITLE_LENGTH = 120;
const MAX_MESSAGE_LENGTH = 3000;
const INSERT_BATCH_SIZE = 1000;

export const sendCourseAnnouncement = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Vui lòng đăng nhập.' });
      return;
    }

    const courseId = String(req.body?.courseId || '');
    const title =
      typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const message =
      typeof req.body?.message === 'string' ? req.body.message.trim() : '';

    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      res
        .status(400)
        .json({ success: false, message: 'Vui lòng chọn khóa học hợp lệ.' });
      return;
    }
    if (!title || title.length > MAX_TITLE_LENGTH) {
      res.status(400).json({
        success: false,
        message: `Tiêu đề thông báo phải có từ 1 đến ${MAX_TITLE_LENGTH} ký tự.`,
      });
      return;
    }
    if (!message || message.length > MAX_MESSAGE_LENGTH) {
      res.status(400).json({
        success: false,
        message: `Nội dung thông báo phải có từ 1 đến ${MAX_MESSAGE_LENGTH} ký tự.`,
      });
      return;
    }

    const course = await Course.findById(courseId).select(
      '_id instructorId title status isDeleted',
    );
    if (!course || course.isDeleted) {
      res
        .status(404)
        .json({ success: false, message: 'Không tìm thấy khóa học.' });
      return;
    }
    if (
      req.user.role !== 'ADMIN' &&
      String(course.instructorId) !== String(req.user._id)
    ) {
      res.status(403).json({
        success: false,
        message: 'Bạn không có quyền gửi thông báo cho khóa học này.',
      });
      return;
    }
    if (course.status !== 'PUBLISHED') {
      res.status(400).json({
        success: false,
        message: 'Chỉ có thể gửi thông báo cho khóa học đã xuất bản.',
      });
      return;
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

    const senderId = String(req.user._id);
    const recipientIds = Array.from(
      new Set(
        [...paidOrPendingOrderUserIds, ...enrolledInteractionUserIds]
          .map(String)
          .filter((id) => id !== senderId),
      ),
    );

    if (recipientIds.length === 0) {
      res.status(200).json({
        success: true,
        message: 'Khóa học chưa có học viên ghi danh để nhận thông báo.',
        recipientCount: 0,
      });
      return;
    }

    for (
      let start = 0;
      start < recipientIds.length;
      start += INSERT_BATCH_SIZE
    ) {
      const batch = recipientIds.slice(start, start + INSERT_BATCH_SIZE);
      await Notification.insertMany(
        batch.map((recipientId) => ({
          recipientId: new mongoose.Types.ObjectId(recipientId),
          senderId: req.user!._id,
          courseId: course._id,
          type: 'COURSE_ANNOUNCEMENT',
          title,
          message,
          isRead: false,
        })),
      );
    }

    res.status(201).json({
      success: true,
      message: `Đã gửi thông báo đến ${recipientIds.length} học viên của khóa học “${course.title}”.`,
      recipientCount: recipientIds.length,
    });
  } catch (error) {
    console.error(
      '[InstructorNotificationController] send announcement error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Không thể gửi thông báo lúc này. Vui lòng thử lại.',
    });
  }
};
