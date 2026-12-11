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

// Chat RAG - bảo vệ bằng Rate-limit theo IP + Quota theo ngày (Guest & User)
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

// Kiểm tra hạn mức hỏi AI hôm nay (Guest theo IP, User theo tài khoản)
router.get('/quota', optionalAuthenticateToken, getAiQuota);

// Chỉ Admin mới được phép reset quota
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
