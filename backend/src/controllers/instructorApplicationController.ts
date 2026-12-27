import { Response } from 'express';

import { AuthRequest } from '../middlewares/auth';

import * as instructorApplicationService from '../services/instructorApplicationService';
import { ServiceError } from '../utils/ServiceError';

/**
 * POST /api/v1/instructor/apply
 * Học viên gửi đơn đăng ký làm giảng viên
 */
export const submitApplication = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorApplicationService.submitApplication(
      req.user,
      req.body,
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    if (
      error instanceof Error &&
      (error.name === 'DocumentNotFoundError' ||
        ('code' in error && error.code === 11000))
    ) {
      res.status(409).json({
        success: false,
        message:
          'Hồ sơ đã thay đổi. Vui lòng tải lại trang trước khi cập nhật.',
      });
      return;
    }
    console.error('[InstructorApplication] submitApplication error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi gửi đơn đăng ký làm giảng viên',
    });
  }
};

/**
 * GET /api/v1/instructor/my-application
 * Lấy đơn đăng ký gần nhất của học viên
 */
export const getMyApplication = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorApplicationService.getMyApplication(
      req.user,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[InstructorApplication] getMyApplication error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi tải đơn đăng ký',
    });
  }
};

/**
 * GET /api/v1/admin/instructor-applications
 * Quản trị viên lấy danh sách đơn đăng ký
 */
export const getApplications = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorApplicationService.getApplications(
      req.query,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[InstructorApplication] getApplications error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi tải danh sách đơn đăng ký',
    });
  }
};

/**
 * PUT /api/v1/admin/instructor-applications/:id/approve
 * Quản trị viên duyệt đơn -> Nâng quyền User thành INSTRUCTOR
 */
export const approveApplication = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorApplicationService.approveApplication(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[InstructorApplication] approveApplication error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi phê duyệt đơn đăng ký',
    });
  }
};

/**
 * PUT /api/v1/admin/instructor-applications/:id/reject
 * Quản trị viên từ chối đơn
 */
export const rejectApplication = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorApplicationService.rejectApplication(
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
    console.error('[InstructorApplication] rejectApplication error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi từ chối đơn đăng ký',
    });
  }
};
