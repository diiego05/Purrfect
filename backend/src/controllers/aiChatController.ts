import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth';
import { ChatMessage, saveMessage } from '../models/ChatMessage';
import {
  chat,
  streamChat,
  getQuickSuggestions,
  resolveContextCourseId,
} from '../services/aiChatService';
import {
  getAiQuotaStatus,
  refundAiQuota,
  reserveAiQuota,
  resetAiQuotaForSubject,
  resolveAiQuotaSubject,
} from '../services/aiQuotaService';
import {
  getRagStats,
  reindexAllKnowledgeBase,
} from '../services/ragIndexerService';

const MAX_PROMPT_LENGTH = 1500;

function extractPromptAndCourse(req: AuthRequest) {
  const userPrompt = String(req.body.userPrompt || req.body.message || '').trim();
  const courseId = req.body.courseId ? String(req.body.courseId).trim() : null;
  const courseSlug = req.body.courseSlug
    ? String(req.body.courseSlug).trim()
    : null;
  return { userPrompt, courseId, courseSlug };
}

/**
 * POST /api/v1/ai/chat hoặc POST /api/ai/chat
 */
export const sendChatMessage = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  const { userPrompt, courseId, courseSlug } = extractPromptAndCourse(req);

  if (!userPrompt) {
    res.status(400).json({
      success: false,
      message: 'Vui lòng nhập câu hỏi của bạn.',
    });
    return;
  }

  if (userPrompt.length > MAX_PROMPT_LENGTH) {
    res.status(400).json({
      success: false,
      message: `Câu hỏi quá dài (tối đa ${MAX_PROMPT_LENGTH} ký tự).`,
    });
    return;
  }

  const subject = resolveAiQuotaSubject(req);
  let reserved = false;

  try {
    const quotaResult = await reserveAiQuota(subject);
    if (!quotaResult.allowed) {
      res.status(429).json({
        success: false,
        code: 'QUOTA_EXCEEDED',
        message:
          subject.subjectType === 'GUEST'
            ? `Bạn đã hết ${quotaResult.quota.limit} lượt hỏi Trợ lý AI miễn phí hôm nay. Hãy đăng nhập để nhận đến 50 lượt/ngày!`
            : `Bạn đã dùng hết hạn mức ${quotaResult.quota.limit} lượt hỏi Trợ lý AI hôm nay. Hạn mức sẽ tự động làm mới vào ngày mai!`,
        quota: quotaResult.quota,
      });
      return;
    }
    reserved = quotaResult.reserved;

    const resolvedCourseId = await resolveContextCourseId(courseId, courseSlug);
    const studentId = req.user ? String(req.user._id) : null;

    await saveMessage({
      studentId,
      courseId: resolvedCourseId,
      role: 'USER',
      prompt: userPrompt,
    });

    const aiResponse = await chat(userPrompt, {
      user: req.user,
      courseId: resolvedCourseId,
      courseSlug,
    });

    await saveMessage({
      studentId,
      courseId: resolvedCourseId,
      role: 'ASSISTANT',
      prompt: aiResponse.message,
    });

    res.json({
      success: true,
      data: {
        message: aiResponse.message,
        suggestedCourses: aiResponse.suggestedCourses,
        sources: aiResponse.sources,
        ragMode: aiResponse.ragMode,
        quota: quotaResult.quota,
      },
      quota: quotaResult.quota,
    });
  } catch (err) {
    console.error('[AiChatController] sendChatMessage error:', err);
    if (reserved) {
      await refundAiQuota(subject);
    }
    res.status(503).json({
      success: false,
      message:
        'Trợ lý AI đang bận phản hồi. Bạn có thể tham khảo Danh mục khóa học nổi bật hoặc Trung tâm hỗ trợ.',
      fallback: {
        faqUrl: '/faq',
        coursesUrl: '/courses',
        supportEmail: 'support@purrfect.vn',
      },
    });
  }
};

/**
 * POST /api/v1/ai/chat/stream hoặc POST /api/ai/chat/stream
 */
export const sendChatMessageStream = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  const { userPrompt, courseId, courseSlug } = extractPromptAndCourse(req);

  if (!userPrompt) {
    res.status(400).json({
      success: false,
      message: 'Vui lòng nhập câu hỏi của bạn.',
    });
    return;
  }

  if (userPrompt.length > MAX_PROMPT_LENGTH) {
    res.status(400).json({
      success: false,
      message: `Câu hỏi quá dài (tối đa ${MAX_PROMPT_LENGTH} ký tự).`,
    });
    return;
  }

  const subject = resolveAiQuotaSubject(req);
  let quotaResult;
  try {
    quotaResult = await reserveAiQuota(subject);
  } catch (err) {
    console.error('[AiChatController] quota reserve error:', err);
    res.status(500).json({
      success: false,
      message: 'Không thể kiểm tra hạn mức AI lúc này. Vui lòng thử lại.',
    });
    return;
  }

  if (!quotaResult.allowed) {
    res.status(429).json({
      success: false,
      code: 'QUOTA_EXCEEDED',
      message:
        subject.subjectType === 'GUEST'
          ? `Bạn đã hết ${quotaResult.quota.limit} lượt hỏi Trợ lý AI miễn phí hôm nay. Hãy đăng nhập để nhận đến 50 lượt/ngày!`
          : `Bạn đã dùng hết hạn mức ${quotaResult.quota.limit} lượt hỏi Trợ lý AI hôm nay. Hạn mức sẽ tự động làm mới vào ngày mai!`,
      quota: quotaResult.quota,
    });
    return;
  }

  const resolvedCourseId = await resolveContextCourseId(courseId, courseSlug);
  const studentId = req.user ? String(req.user._id) : null;

  await saveMessage({
    studentId,
    courseId: resolvedCourseId,
    role: 'USER',
    prompt: userPrompt,
  });

  // Khởi tạo luồng Server-Sent Events (SSE)
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  try {
    const stream = streamChat(userPrompt, {
      user: req.user,
      courseId: resolvedCourseId,
      courseSlug,
    });
    let fullResponseText = '';

    for await (const chunk of stream) {
      if (chunk.type === 'token') {
        fullResponseText += chunk.token || '';
        res.write(
          `data: ${JSON.stringify({ type: 'token', token: chunk.token })}\n\n`,
        );
      } else if (chunk.type === 'done') {
        await saveMessage({
          studentId,
          courseId: resolvedCourseId,
          role: 'ASSISTANT',
          prompt: fullResponseText,
        });

        res.write(
          `data: ${JSON.stringify({
            type: 'done',
            suggestedCourses: chunk.suggestedCourses || [],
            sources: chunk.sources || [],
            ragMode: chunk.ragMode || 'RULE_BASED',
            quota: quotaResult.quota,
          })}\n\n`,
        );
      }
    }
    res.end();
  } catch (err) {
    console.error('[AiChatController] sendChatMessageStream error:', err);
    if (quotaResult.reserved) {
      await refundAiQuota(subject);
    }
    res.write(
      `data: ${JSON.stringify({
        type: 'error',
        message: 'Trợ lý AI đang bận phản hồi. Vui lòng thử lại sau.',
      })}\n\n`,
    );
    res.end();
  }
};

/**
 * GET /api/v1/ai/messages hoặc GET /api/ai/messages
 */
export const getChatMessages = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.user) {
      res.json({ success: true, data: [] });
      return;
    }

    const { courseId } = req.query;
    const filter: Record<string, unknown> = { studentId: req.user._id };
    if (courseId) {
      filter.courseId = courseId;
    }

    const messages = await ChatMessage.find(filter)
      .sort({ createdAt: 1 })
      .limit(50)
      .lean();

    res.json({
      success: true,
      data: messages,
    });
  } catch {
    res.status(500).json({
      success: false,
      message: 'Không thể lấy lịch sử tin nhắn.',
    });
  }
};

/**
 * GET /api/v1/ai/quota hoặc GET /api/ai/quota
 */
export const getAiQuota = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const subject = resolveAiQuotaSubject(req);
    const quota = await getAiQuotaStatus(subject);
    res.json({
      success: true,
      data: quota,
    });
  } catch (err) {
    console.error('[AiChatController] getAiQuota error:', err);
    res.status(500).json({
      success: false,
      message: 'Không thể kiểm tra hạn mức Trợ lý AI.',
    });
  }
};

/**
 * POST /api/v1/ai/quota/reset hoặc POST /api/ai/quota/reset
 * Chỉ Quản trị viên (Admin) mới được phép đặt lại hạn mức
 */
export const resetAiQuota = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const targetUserId = req.body?.userId ? String(req.body.userId).trim() : '';
    const targetSubjectKey = req.body?.subjectKey
      ? String(req.body.subjectKey).trim()
      : targetUserId
        ? `user:${targetUserId}`
        : resolveAiQuotaSubject(req).subjectKey;

    await resetAiQuotaForSubject(targetSubjectKey);
    res.json({
      success: true,
      message: 'Đã đặt lại hạn mức hỏi Trợ lý AI cho đối tượng chỉ định.',
      data: { subjectKey: targetSubjectKey, used: 0 },
    });
  } catch (err) {
    console.error('[AiChatController] resetAiQuota error:', err);
    res.status(500).json({
      success: false,
      message: 'Không thể đặt lại hạn mức Trợ lý AI.',
    });
  }
};

/**
 * GET /api/v1/ai/suggestions hoặc GET /api/ai/suggestions
 */
export const getAiSuggestions = async (
  _req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const suggestions = getQuickSuggestions();
    res.json({
      success: true,
      data: suggestions,
    });
  } catch {
    res.status(500).json({
      success: false,
      message: 'Không thể lấy danh sách gợi ý.',
    });
  }
};

/**
 * GET /api/v1/ai/rag/stats [Admin]
 * Thống kê trạng thái Vector Store `rag_chunks`
 */
export const getRagKnowledgeStats = async (
  _req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const stats = await getRagStats();
    res.json({
      success: true,
      data: stats,
    });
  } catch (err) {
    console.error('[AiChatController] getRagKnowledgeStats error:', err);
    res.status(500).json({
      success: false,
      message: 'Không thể tải thống kê cơ sở tri thức RAG.',
    });
  }
};

/**
 * POST /api/v1/ai/rag/reindex [Admin]
 * Chủ động re-index toàn bộ tri thức RAG vào MongoDB `rag_chunks`
 */
export const reindexRagKnowledgeBase = async (
  _req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await reindexAllKnowledgeBase();
    res.json({
      success: true,
      message: 'Đã đồng bộ lại toàn bộ cơ sở tri thức RAG thành công.',
      data: result,
    });
  } catch (err) {
    console.error('[AiChatController] reindexRagKnowledgeBase error:', err);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi đồng bộ cơ sở tri thức RAG.',
    });
  }
};
