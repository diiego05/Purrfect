import { Request, Response } from 'express';

import { AuthRequest } from '../middlewares/auth';

import * as onboardingService from '../services/onboardingService';
import { ServiceError } from '../utils/ServiceError';
export { seedSkillsIfEmpty } from '../services/onboardingService';

/**
 * Lấy toàn bộ danh mục và kỹ năng phục vụ trang Onboarding
 * GET /api/courses/onboarding-data
 */
export const getOnboardingData = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await onboardingService.getOnboardingData();
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[Onboarding] Lỗi khi lấy data onboarding:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy dữ liệu onboarding',
    });
  }
};

/**
 * Lưu khảo sát Onboarding của người dùng
 * POST /api/auth/onboarding
 */
export const saveOnboardingSurvey = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await onboardingService.saveOnboardingSurvey(
      req.user,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[Onboarding] Lỗi khi lưu khảo sát:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lưu khảo sát onboarding',
    });
  }
};

/**
 * Lấy khảo sát Onboarding của người dùng hiện tại (nếu có)
 * GET /api/auth/onboarding
 */
export const getUserOnboarding = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await onboardingService.getUserOnboarding(req.user);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[Onboarding] Lỗi khi lấy khảo sát user:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi lấy thông tin khảo sát',
    });
  }
};
