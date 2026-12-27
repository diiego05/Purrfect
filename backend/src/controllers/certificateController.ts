import { Request, Response } from 'express';

import type { AuthRequest } from '../middlewares/auth';

import * as certificateService from '../services/certificateService';
import { ServiceError } from '../utils/ServiceError';
export { issueCertificate } from '../services/certificateService';

/**
 * GET /my-certificates
 * Lấy danh sách chứng chỉ của học viên đang đăng nhập.
 */
export const getMyCertificates = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await certificateService.getMyCertificates(req.user);
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof ServiceError) {
      res.status(err.status).json(err.details);
      return;
    }
    console.error('[getMyCertificates]', err);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi khi lấy danh sách chứng chỉ' });
  }
};

/**
 * GET /my-certificates/:id
 * Lấy chi tiết 1 chứng chỉ (chỉ chủ sở hữu mới xem được).
 */
export const getCertificateById = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await certificateService.getCertificateById(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof ServiceError) {
      res.status(err.status).json(err.details);
      return;
    }
    console.error('[getCertificateById]', err);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi khi lấy thông tin chứng chỉ' });
  }
};

/**
 * GET /certificates/verify/:code
 * Alternative Flow 6a: Xác thực chứng chỉ công khai theo mã certificateCode.
 * Không yêu cầu đăng nhập.
 */
export const verifyCertificate = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await certificateService.verifyCertificate(req.params);
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof ServiceError) {
      res.status(err.status).json(err.details);
      return;
    }
    console.error('[verifyCertificate]', err);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi khi xác thực chứng chỉ' });
  }
};

/**
 * GET /my-certificates/progress/:courseId
 * Lấy tiến độ bài giảng đã hoàn thành & chứng chỉ hiện có (nếu có) của học viên cho 1 khóa học.
 */
export const getCourseLearningProgress = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await certificateService.getCourseLearningProgress(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof ServiceError) {
      res.status(err.status).json(err.details);
      return;
    }
    console.error('[getCourseLearningProgress]', err);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi khi tải tiến độ học tập' });
  }
};

/**
 * POST /my-certificates/issue
 * Phát hành chứng chỉ cho học viên khi hoàn thành 100% khóa học.
 */
export const issueCertificateForStudent = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await certificateService.issueCertificateForStudent(
      req.user,
      req.body,
    );
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof ServiceError) {
      res.status(err.status).json(err.details);
      return;
    }
    console.error('[issueCertificateForStudent]', err);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi khi phát hành chứng chỉ' });
  }
};
