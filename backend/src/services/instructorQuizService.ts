import { UserAiQuota } from '../domain/accounts';
import { generateQuizWithAi } from '../services/aiQuizService';

import type { IUser } from '../models/User';
import { User } from '../models/User';
import { ServiceError } from '../utils/ServiceError';

const WEEKLY_AI_QUIZ_LIMIT = 5;

/**
 * Tính toán hạn mức tạo Quiz AI hàng tuần cho Giảng viên (tối đa 5 lần/tuần)
 */
async function getUserQuizQuota(userId: string | any) {
  const user = await User.findById(userId);
  if (!user) {
    return {
      limit: WEEKLY_AI_QUIZ_LIMIT,
      used: 0,
      remaining: WEEKLY_AI_QUIZ_LIMIT,
      resetDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    };
  }

  const now = new Date();
  if (!user.aiQuizWeekStartDate) {
    user.aiQuizWeekStartDate = now;
    await user.save();
  }
  const weekStart = user.aiQuizWeekStartDate
    ? new Date(user.aiQuizWeekStartDate)
    : now;
  const diffDays =
    (now.getTime() - weekStart.getTime()) / (1000 * 60 * 60 * 24);

  // Nếu đã sang tuần mới (>= 7 ngày) -> tự động reset quota về 5 lần
  if (diffDays >= 7) {
    user.aiQuizWeeklyUsage = 0;
    user.aiQuizWeekStartDate = now;
    await user.save();
  }

  const used = user.aiQuizWeeklyUsage || 0;
  const remaining = new UserAiQuota(
    now.toISOString().slice(0, 7),
    used,
    WEEKLY_AI_QUIZ_LIMIT,
    undefined,
    undefined,
    String(userId),
  ).getRemainingQuizGeneration();
  const resetDate = new Date(
    new Date(user.aiQuizWeekStartDate || now).getTime() +
      7 * 24 * 60 * 60 * 1000,
  );

  return {
    limit: WEEKLY_AI_QUIZ_LIMIT,
    used,
    remaining,
    resetDate,
  };
}
export async function getAiQuizQuotaHandler(actor: IUser | undefined) {
  const userId = actor?._id;
  if (!userId) {
    return {
      success: true,
      data: {
        limit: WEEKLY_AI_QUIZ_LIMIT,
        used: 0,
        remaining: WEEKLY_AI_QUIZ_LIMIT,
        resetDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    };
  }

  const quota = await getUserQuizQuota(userId);
  return {
    success: true,
    data: quota,
  };
}

export async function generateQuizHandler(
  actor: IUser | undefined,
  input: Record<string, any>,
) {
  const { topic, content, multipleChoiceCount, essayCount, difficulty } = input;

  if (!topic || typeof topic !== 'string' || !topic.trim()) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng cung cấp chủ đề hoặc tên bài học (topic)',
    });
  }

  // Kiểm tra hạn mức tuần nếu người dùng đã đăng nhập
  const userId = actor?._id;
  let quotaInfo = null;
  if (userId) {
    quotaInfo = await getUserQuizQuota(userId);
    if (quotaInfo.remaining <= 0) {
      throw new ServiceError(429, {
        success: false,
        message:
          'Bạn đã sử dụng hết hạn mức 5 lần tạo Quiz bằng AI trong tuần này. Vui lòng chờ đến tuần mới để được cấp lại hạn mức!',
        quota: quotaInfo,
      });
    }
  }

  const result = await generateQuizWithAi({
    topic: topic.trim(),
    content: typeof content === 'string' ? content : undefined,
    multipleChoiceCount: Number(multipleChoiceCount) || 4,
    essayCount: essayCount !== undefined ? Number(essayCount) : 1,
    difficulty:
      difficulty === 'Easy' || difficulty === 'Hard' ? difficulty : 'Medium',
  });

  if (!result.quiz) {
    throw new ServiceError(503, {
      success: false,
      message: result.message || 'AI chưa thể tạo bộ câu hỏi từ tài liệu.',
    });
  }

  // Mỗi lần tạo được một bộ đề đều tính là một lượt, kể cả khi dùng câu hỏi
  // dự phòng; tránh làm mới màn hình khiến hạn mức quay lại 5/5.
  if (userId) {
    await User.findByIdAndUpdate(userId, {
      $inc: { aiQuizWeeklyUsage: 1 },
    });
    quotaInfo = await getUserQuizQuota(userId);
  }

  return {
    success: true,
    data: result.quiz,
    isAiGenerated: result.isAiGenerated,
    message: result.message,
    quota: quotaInfo,
  };
}
