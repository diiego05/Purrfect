import { Response } from 'express';

import { AuthRequest } from '../middlewares/auth';

import * as reviewService from '../services/reviewService';
import { ServiceError } from '../utils/ServiceError';

/**
 * POST /api/v1/reviews/:id/reply hoặc /api/reviews/:id/reply
 * Lược đồ tuần tự Sequence Diagram 3.2.23 (sd PhanHoiDanhGia)
 * Actor: Instructor (hoặc Admin)
 */
export const replyToReview = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await reviewService.replyToReview(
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
    console.error('[ReviewController] Error in replyToReview:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi phản hồi đánh giá.',
    });
  }
};

/**
 * PUT /api/v1/reviews/:id/reply
 * Alternative Flow 4a1: Giảng viên chỉnh sửa phản hồi đã gửi
 */
export const updateReviewReply = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await reviewService.updateReviewReply(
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
    console.error('[ReviewController] Error in updateReviewReply:', error);
    res.status(500).json({ success: false, message: 'Lỗi cập nhật phản hồi' });
  }
};

/**
 * DELETE /api/v1/reviews/:id/reply
 * Alternative Flow 4a2: Giảng viên xóa phản hồi đã gửi
 */
export const deleteReviewReply = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await reviewService.deleteReviewReply(req.user, req.params);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[ReviewController] Error in deleteReviewReply:', error);
    res.status(500).json({ success: false, message: 'Lỗi xóa phản hồi' });
  }
};

/**
 * GET /api/v1/courses/:courseId/reviews hoặc /api/courses/:courseId/reviews
 * Lấy danh sách đánh giá của khóa học (kèm phân bố sao và thống kê)
 */
export const getCourseReviews = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await reviewService.getCourseReviews(req.user, req.params);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[ReviewController] Error in getCourseReviews:', error);
    res.status(500).json({ success: false, message: 'Lỗi tải đánh giá' });
  }
};

/**
 * POST /api/v1/courses/:courseId/reviews hoặc /api/courses/:courseId/reviews
 * Học viên gửi đánh giá mới hoặc cập nhật đánh giá của mình
 */
export const submitCourseReview = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await reviewService.submitCourseReview(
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
    console.error('[ReviewController] Error in submitCourseReview:', error);
    res.status(500).json({ success: false, message: 'Lỗi gửi đánh giá' });
  }
};

/**
 * GET /api/v1/instructor/reviews hoặc /api/instructor/reviews
 * Giảng viên / Admin xem danh sách tất cả đánh giá của các khóa học mình quản lý
 */
export const getInstructorReviews = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await reviewService.getInstructorReviews(
      req.user,
      req.query,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[ReviewController] Error in getInstructorReviews:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi tải danh sách đánh giá của giảng viên',
    });
  }
};
