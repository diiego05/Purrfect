import { Response } from 'express';

import { AuthRequest } from '../middlewares/auth';

import * as discussionService from '../services/discussionService';
import { ServiceError } from '../utils/ServiceError';
export {
  FormattedDiscussionQuestion,
  FormattedDiscussionReply,
  FormattedUser,
} from '../services/discussionService';

/**
 * POST /api/v1/lectures/:id/discussions hoặc POST /api/lectures/:id/discussions
 * Khớp Lược đồ tuần tự 3.2.22:
 * Student -> POST /api/v1/lectures/:id/discussions (content)
 * -> [Content Empty]: 400 Bad Request (Content is required)
 * -> [Valid Input]: createComment(userId, courseId, lectureId, content, parentId = null)
 *    -> Send notification (New question in lecture) to Instructor
 *    -> 201 Created (newDiscussion)
 */
export const createLectureDiscussion = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await discussionService.createLectureDiscussion(
      req.user,
      req.params,
      req.query,
      req.body,
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[DiscussionController] Error creating discussion:', error);
    res.status(500).json({
      success: false,
      message: 'Đã xảy ra lỗi khi tạo thảo luận. Vui lòng thử lại sau.',
    });
  }
};

/**
 * POST /api/v1/discussions/:id/replies hoặc POST /api/discussions/:id/replies
 * Khớp Lược đồ tuần tự 3.2.22:
 * Instructor / Student -> POST /api/v1/discussions/:id/replies (content)
 * -> [Empty or Discussion Not Found]: 400 Bad Request (Invalid reply or discussion not found)
 * -> [Valid Reply]: createReply(instructorId, courseId, lectureId, content, parentId = id)
 *    -> Send notification (New reply to your question) to Student
 *    -> 201 Created (replyObject)
 */
export const createDiscussionReply = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await discussionService.createDiscussionReply(
      req.user,
      req.params,
      req.body,
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[DiscussionController] Error creating reply:', error);
    res.status(500).json({
      success: false,
      message: 'Đã xảy ra lỗi khi gửi phản hồi. Vui lòng thử lại sau.',
    });
  }
};

/**
 * PATCH /api/v1/discussions/:replyId/pin hoặc PATCH /api/discussions/:replyId/pin
 * Khớp Lược đồ tuần tự 3.2.22:
 * Instructor -> PATCH /api/v1/discussions/:replyId/pin ()
 * -> updatePinStatus(replyId, isPinned = true)
 * -> 200 OK (Pinned as official answer)
 */
export const pinOfficialAnswer = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await discussionService.pinOfficialAnswer(
      req.user,
      req.params,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[DiscussionController] Error pinning answer:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể cập nhật trạng thái ghim.',
    });
  }
};

/**
 * GET /api/v1/lectures/:id/discussions hoặc GET /api/lectures/:id/discussions
 * Lấy danh sách câu hỏi thảo luận kèm các phản hồi lồng nhau của một bài giảng
 * PreCondition: Học viên đã ghi danh, Giảng viên khóa học, hoặc Admin
 */
export const getLectureDiscussions = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await discussionService.getLectureDiscussions(
      req.user,
      req.params,
      req.query,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[DiscussionController] Error fetching discussions:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể tải danh sách thảo luận.',
    });
  }
};

/**
 * PATCH /api/v1/discussions/:id/upvote hoặc POST /api/discussions/:id/upvote
 * Thích hoặc bỏ thích một bình luận / câu hỏi
 */
export const toggleUpvoteDiscussion = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await discussionService.toggleUpvoteDiscussion(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[DiscussionController] Error upvoting discussion:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể cập nhật lượt thích.',
    });
  }
};

/**
 * DELETE /api/v1/discussions/:id hoặc DELETE /api/discussions/:id
 * Xóa câu hỏi hoặc câu trả lời (Chỉ tác giả, Giảng viên sở hữu, hoặc Admin)
 */
export const deleteDiscussion = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await discussionService.deleteDiscussion(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[DiscussionController] Error deleting discussion:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể xóa thảo luận.',
    });
  }
};

/**
 * GET /api/v1/notifications
 * Lấy danh sách thông báo của người dùng hiện tại (Admin / Giảng viên / Học viên)
 */
export const getUserNotifications = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await discussionService.getUserNotifications(req.user);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[DiscussionController] Error getting notifications:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể lấy danh sách thông báo.',
    });
  }
};

/**
 * PATCH /api/v1/notifications/:id/read
 * Đánh dấu một thông báo đã đọc
 */
export const markNotificationAsRead = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await discussionService.markNotificationAsRead(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[DiscussionController] Error mark notification as read:',
      error,
    );
    res.status(500).json({ success: false, message: 'Lỗi cập nhật thông báo' });
  }
};

/**
 * PATCH /api/v1/notifications/read-all
 * Đánh dấu tất cả thông báo đã đọc
 */
export const markAllNotificationsAsRead = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await discussionService.markAllNotificationsAsRead(req.user);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[DiscussionController] Error mark all notifications as read:',
      error,
    );
    res.status(500).json({ success: false, message: 'Lỗi cập nhật thông báo' });
  }
};
