import { Response } from 'express';

import { AuthRequest } from '../middlewares/auth';

import * as instructorQuizService from '../services/instructorQuizService';
import { ServiceError } from '../utils/ServiceError';

/**
 * GET /api/ai/quiz/quota
 * Lấy số credit / hạn mức tạo quiz tuần này của giảng viên
 */
export async function getAiQuizQuotaHandler(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const result = await instructorQuizService.getAiQuizQuotaHandler(req.user);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Error getting AI quiz quota:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi kiểm tra hạn mức AI Quiz.',
    });
  }
}

/**
 * POST /api/ai/quiz/generate
 * Soạn bộ câu hỏi trắc nghiệm & tự luận bằng AI
 */
export async function generateQuizHandler(
  req: AuthRequest,
  res: Response,
): Promise<void> {
  try {
    const result = await instructorQuizService.generateQuizHandler(
      req.user,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Error generating quiz with AI:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể tạo bộ câu hỏi lúc này. Vui lòng thử lại sau.',
    });
  }
}
