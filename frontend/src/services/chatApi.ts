import { authFetch } from './authApi';
import { parseApiJson } from '../utils/api';
import type {
  ChatAttachment,
  ChatContactItem,
  ChatConversationItem,
  ChatFilterTab,
  ChatMessageItem,
  ConversationType,
} from '../types/chat';

const API_BASE = '/api/v1/chat';
const PRODUCTION_RENDER_ORIGIN = 'https://purrfect-5h9d.onrender.com';

export const resolveSocketUrl = (): string => {
  const envUrl = import.meta.env.VITE_SOCKET_URL as string | undefined;
  if (envUrl && envUrl.trim()) return envUrl.trim();
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return window.location.origin;
    }
  }
  return (
    (import.meta.env.VITE_API_ORIGIN as string | undefined)?.trim() ||
    PRODUCTION_RENDER_ORIGIN
  );
};

export const chatApi = {
  getSocketToken: async (): Promise<string> => {
    const res = await authFetch(`${API_BASE}/socket-token`);
    const data = await parseApiJson<{ success: boolean; token: string }>(
      res,
      'Không thể lấy phiên kết nối chat',
    );
    return data.token;
  },

  getUnreadCount: async (): Promise<number> => {
    const res = await authFetch(`${API_BASE}/unread-count`);
    const data = await parseApiJson<{ success: boolean; unreadCount: number }>(
      res,
      'Không thể tải số tin nhắn chưa đọc',
    );
    return data.unreadCount || 0;
  },

  getContacts: async (search = ''): Promise<ChatContactItem[]> => {
    const query = search.trim()
      ? `?search=${encodeURIComponent(search.trim())}`
      : '';
    const res = await authFetch(`${API_BASE}/contacts${query}`);
    const data = await parseApiJson<{
      success: boolean;
      data: ChatContactItem[];
    }>(res, 'Không thể tải danh bạ liên hệ');
    return data.data || [];
  },

  getConversations: async (params?: {
    filter?: ChatFilterTab;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<{ items: ChatConversationItem[]; total: number }> => {
    const qs = new URLSearchParams();
    if (params?.filter && params.filter !== 'ALL') {
      qs.set('filter', params.filter);
    }
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));

    const url = `${API_BASE}/conversations${qs.toString() ? `?${qs.toString()}` : ''}`;
    const res = await authFetch(url);
    const data = await parseApiJson<{
      success: boolean;
      data: ChatConversationItem[];
      total: number;
    }>(res, 'Không thể tải danh sách cuộc trò chuyện');
    return { items: data.data || [], total: data.total || 0 };
  },

  openConversation: async (payload: {
    targetUserId?: string;
    targetType?: ConversationType;
    courseId?: string;
  }): Promise<ChatConversationItem> => {
    const res = await authFetch(`${API_BASE}/conversations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await parseApiJson<{
      success: boolean;
      data: ChatConversationItem;
    }>(res, 'Không thể mở cuộc trò chuyện');
    return data.data;
  },

  getMessages: async (
    conversationId: string,
    before?: string,
    limit = 30,
  ): Promise<{ messages: ChatMessageItem[]; hasMore: boolean }> => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (before) qs.set('before', before);
    const res = await authFetch(
      `${API_BASE}/conversations/${encodeURIComponent(conversationId)}/messages?${qs.toString()}`,
    );
    const data = await parseApiJson<{
      success: boolean;
      data: ChatMessageItem[];
      hasMore: boolean;
    }>(res, 'Không thể tải lịch sử tin nhắn');
    return { messages: data.data || [], hasMore: Boolean(data.hasMore) };
  },

  sendMessage: async (
    conversationId: string,
    payload: {
      content?: string;
      attachments?: ChatAttachment[];
      courseId?: string;
    },
  ): Promise<ChatMessageItem> => {
    const res = await authFetch(
      `${API_BASE}/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    const data = await parseApiJson<{
      success: boolean;
      data: ChatMessageItem;
    }>(res, 'Không thể gửi tin nhắn');
    return data.data;
  },

  markAsRead: async (conversationId: string): Promise<void> => {
    const res = await authFetch(
      `${API_BASE}/conversations/${encodeURIComponent(conversationId)}/read`,
      { method: 'PATCH' },
    );
    await parseApiJson(res, 'Không thể cập nhật trạng thái đã đọc');
  },

  uploadAttachment: async (file: File): Promise<ChatAttachment> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await authFetch(`${API_BASE}/upload`, {
      method: 'POST',
      body: formData,
    });
    const data = await parseApiJson<{
      success: boolean;
      data: ChatAttachment;
    }>(res, 'Không thể tải tệp đính kèm lên');
    return data.data;
  },

  fetchProtectedAttachmentUrl: async (
    messageId: string,
    index: number,
    download = false,
  ): Promise<string> => {
    const qs = new URLSearchParams({
      messageId,
      index: String(index),
      download: String(download),
    });
    const res = await authFetch(`${API_BASE}/attachment?${qs.toString()}`);
    if (!res.ok) {
      throw new Error('Không thể tải tệp đính kèm');
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },
};
