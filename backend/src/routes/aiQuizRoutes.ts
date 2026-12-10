import { Router } from 'express';
import {
  generateQuizHandler,
  getAiQuizQuotaHandler,
} from '../controllers/aiQuizController';
import { authenticateToken, requireInstructor } from '../middlewares/auth';

const router = Router();

// Endpoint kiểm tra hạn mức credit tạo Quiz bằng AI trong tuần
router.get(
  '/quota',
  authenticateToken,
  requireInstructor,
  getAiQuizQuotaHandler,
);

// Endpoint sinh câu hỏi trắc nghiệm & tự luận bằng AI
router.post(
  '/generate',
  authenticateToken,
  requireInstructor,
  generateQuizHandler,
);

export default router;
