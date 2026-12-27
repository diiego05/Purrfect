import { Response } from 'express';

import { AuthRequest } from '../middlewares/auth';

import * as moderationService from '../services/moderationService';
import { ServiceError } from '../utils/ServiceError';

/**
 * GET /api/v1/admin/moderation/reports
 * Lấy danh sách các báo cáo vi phạm (Admin only)
 */
export const getReports = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await moderationService.getReports(req.query);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[Moderation] getReports error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi tải danh sách báo cáo',
    });
  }
};

/**
 * GET /api/v1/admin/moderation/reports/:id
 * Xem chi tiết một báo cáo (Admin only)
 */
export const getReportDetail = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await moderationService.getReportDetail(req.params);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[Moderation] getReportDetail error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi tải chi tiết báo cáo',
    });
  }
};

/**
 * PUT /api/v1/admin/moderation/reports/:id
 * Khớp Sequence Diagram 3.2.26: ModerationController xử lý moderateReport
 * action = 'DISMISS' | 'HIDE_OR_DELETE'
 */
export const moderateReport = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await moderationService.moderateReport(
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
    console.error('[Moderation] moderateReport error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi kiểm duyệt nội dung',
    });
  }
};

/**
 * POST /api/v1/moderation/report
 * Người dùng báo cáo nội dung vi phạm
 */
export const submitReport = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await moderationService.submitReport(req.user, req.body);
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[Moderation] submitReport error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi gửi báo cáo',
    });
  }
};

/**
 * POST /api/v1/admin/moderation/lock-account/:userId
 * Admin khóa tài khoản vi phạm (Exception Flow 5b)
 */
export const lockAccount = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await moderationService.lockAccount(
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
    console.error('[Moderation] lockAccount error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi khóa tài khoản',
    });
  }
};
