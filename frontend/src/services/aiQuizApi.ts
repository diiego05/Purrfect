import { authFetch } from './authApi';
import { parseJsonSafe } from '../utils/api';
import type { QuizDataItem } from '../types/instructorCourse';

const API_BASE = '/api/ai/quiz';

export interface GenerateQuizRequest {
  topic: string;
  content?: string;
  multipleChoiceCount?: number;
  essayCount?: number;
  difficulty?: 'Easy' | 'Medium' | 'Hard';
}

export interface AiQuizQuotaResponse {
  success: boolean;
  data: {
    limit: number;
    used: number;
    remaining: number;
    resetDate: string;
  };
  message?: string;
}

export interface GenerateQuizResponse {
  success: boolean;
  data: QuizDataItem;
  isAiGenerated: boolean;
  message?: string;
  quota?: {
    limit: number;
    used: number;
    remaining: number;
    resetDate: string;
  };
}

export const aiQuizApi = {
  /**
   * Lấy số lượt quota tạo Quiz AI trong tuần của giảng viên (tối đa 5 lượt/tuần)
   */
  async getQuota(): Promise<AiQuizQuotaResponse> {
    const res = await authFetch(`${API_BASE}/quota`);
    return parseJsonSafe<AiQuizQuotaResponse>(
      res,
      'Không thể kiểm tra hạn mức AI Quiz',
    );
  },

  /**
   * Gọi AI sinh câu hỏi trắc nghiệm & tự luận
   */
  async generateQuiz(
    payload: GenerateQuizRequest,
  ): Promise<GenerateQuizResponse> {
    // Không để giao diện bị kẹt ở trạng thái "đang phân tích" khi một proxy
    // hoặc dịch vụ AI ở phía máy chủ không phản hồi.
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30_000);

    try {
      const res = await authFetch(`${API_BASE}/generate`, {
        method: 'POST',
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      return await parseJsonSafe<GenerateQuizResponse>(
        res,
        'Không thể kết nối đến máy chủ AI soạn câu hỏi',
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new Error(
          'AI mất quá lâu để phản hồi (30 giây). Vui lòng thử lại hoặc rút ngắn tài liệu.',
          { cause: error },
        );
      }
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  },
};
