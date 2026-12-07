import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { chatApi, resolveSocketUrl } from '../services/chatApi';
import type { ChatMessageItem, ConversationType } from '../types/chat';

interface ChatContextType {
  socket: Socket | null;
  isConnected: boolean;
  totalUnreadCount: number;
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  refreshUnreadCount: () => Promise<void>;
  openDirectChat: (params: {
    targetUserId?: string;
    targetType?: ConversationType;
    courseId?: string;
  }) => Promise<void>;
  getMessagesRouteForRole: (conversationId?: string) => string;
}

const ChatContext = createContext<ChatContextType | undefined>(undefined);

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, isAuthenticated, navigate } = useAuth();
  const { showToast } = useToast();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [totalUnreadCount, setTotalUnreadCount] = useState(0);
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(null);

  const activeConvRef = useRef<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const userRoleRef = useRef<string | null>(null);

  useEffect(() => {
    activeConvRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    userIdRef.current = user?.id || null;
    userRoleRef.current = user?.role || null;
  }, [user?.id, user?.role]);

  const refreshUnreadCount = useCallback(async () => {
    if (!isAuthenticated) {
      setTotalUnreadCount(0);
      return;
    }
    try {
      const count = await chatApi.getUnreadCount();
      setTotalUnreadCount(count);
    } catch {
      // Bỏ qua lỗi mạng tạm thời
    }
  }, [isAuthenticated]);

  const getMessagesRouteForRole = useCallback(
    (conversationId?: string) => {
      const base =
        user?.role === 'ADMIN'
          ? '/admin/messages'
          : user?.role === 'INSTRUCTOR'
            ? '/instructor/messages'
            : '/messages';
      return conversationId
        ? `${base}?conversationId=${encodeURIComponent(conversationId)}`
        : base;
    },
    [user?.role],
  );

  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      setTotalUnreadCount(0);
      setIsConnected(false);
      setSocket((prev) => {
        prev?.disconnect();
        return null;
      });
      return;
    }

    void refreshUnreadCount();

    const socketUrl = resolveSocketUrl();
    const s = io(socketUrl, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      auth: (cb) => {
        chatApi
          .getSocketToken()
          .then((token) => cb({ token }))
          .catch(() => cb({ token: '' }));
      },
    });

    s.on('connect', () => {
      setIsConnected(true);
      void refreshUnreadCount();
    });

    s.on('disconnect', () => {
      setIsConnected(false);
    });

    s.on(
      'chat:unread:update',
      (payload: { totalUnreadCount?: number }) => {
        if (typeof payload?.totalUnreadCount === 'number') {
          setTotalUnreadCount(payload.totalUnreadCount);
        } else {
          void refreshUnreadCount();
        }
      },
    );

    s.on('chat:admin-unread:refresh', () => {
      void refreshUnreadCount();
    });

    s.on(
      'chat:message:new',
      (payload: { conversationId: string; message: ChatMessageItem }) => {
        const msg = payload?.message;
        if (!msg) return;
        const isOwn = msg.senderId === userIdRef.current;
        const isCoAdminSupportReply =
          userRoleRef.current === 'ADMIN' && msg.senderRole === 'ADMIN';
        if (
          !isOwn &&
          !isCoAdminSupportReply &&
          activeConvRef.current !== payload.conversationId
        ) {
          const preview =
            msg.content ||
            (msg.attachments?.[0]?.fileType === 'IMAGE'
              ? 'Đã gửi một hình ảnh'
              : 'Đã gửi một tệp đính kèm');
          showToast(preview, 'info', `Tin nhắn từ ${msg.senderName}`);
        }
      },
    );

    setSocket(s);

    return () => {
      s.disconnect();
      setSocket(null);
      setIsConnected(false);
    };
  }, [isAuthenticated, user?.id, refreshUnreadCount, showToast]);

  const openDirectChat = useCallback(
    async (params: {
      targetUserId?: string;
      targetType?: ConversationType;
      courseId?: string;
    }) => {
      if (!isAuthenticated) {
        navigate('/login');
        return;
      }
      try {
        const conv = await chatApi.openConversation(params);
        navigate(getMessagesRouteForRole(conv._id));
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Không thể mở cuộc trò chuyện',
          'error',
        );
      }
    },
    [isAuthenticated, navigate, getMessagesRouteForRole, showToast],
  );

  return (
    <ChatContext.Provider
      value={{
        socket,
        isConnected,
        totalUnreadCount,
        activeConversationId,
        setActiveConversationId,
        refreshUnreadCount,
        openDirectChat,
        getMessagesRouteForRole,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useChat = (): ChatContextType => {
  const ctx = useContext(ChatContext);
  if (!ctx) {
    throw new Error('useChat must be used within a ChatProvider');
  }
  return ctx;
};
