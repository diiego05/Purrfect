import { Router } from 'express';
import {
  sendChatMessage,
  sendChatMessageStream,
  getChatMessages,
  getAiQuota,
  resetAiQuota,
  getAiSuggestions,
  getRagKnowledgeStats,
  reindexRagKnowledgeBase,
} from '../controllers/aiChatController';
import {
  authenticateToken,
  optionalAuthenticateToken,
  requireAdmin,
} from '../middlewares/auth';
import { aiChatRateLimiter } from '../middlewares/aiRateLimit';

const router = Router();

// Chat RAG - bảo vệ bằng Rate-limit chống spam theo IP (không giới hạn quota lượt hỏi)
router.post(
  '/chat',
  aiChatRateLimiter,
  optionalAuthenticateToken,
  sendChatMessage,
);
router.post(
  '/chat/stream',
  aiChatRateLimiter,
  optionalAuthenticateToken,
  sendChatMessageStream,
);

// Lịch sử tin nhắn ChatMessage
router.get('/messages', authenticateToken, getChatMessages);

// Quota - không giới hạn lượt hỏi (giữ endpoint tương thích ngược)
router.get('/quota', optionalAuthenticateToken, getAiQuota);
router.post('/quota/reset', authenticateToken, requireAdmin, resetAiQuota);

// Gợi ý câu hỏi nhanh - public
router.get('/suggestions', getAiSuggestions);

// Quản trị cơ sở tri thức RAG (Vector Store) - Admin only
router.get('/rag/stats', authenticateToken, requireAdmin, getRagKnowledgeStats);
router.post(
  '/rag/reindex',
  authenticateToken,
  requireAdmin,
  reindexRagKnowledgeBase,
);

export default router;
