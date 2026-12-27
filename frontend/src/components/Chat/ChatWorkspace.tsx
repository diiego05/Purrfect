import { useLanguage } from '../../context/LanguageContext';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from '../../context/AuthContext';
import { useChat } from '../../context/ChatContext';
import { useToast } from '../../context/ToastContext';
import { chatApi } from '../../services/chatApi';
import type {
  ChatAttachment,
  ChatConversationItem,
  ChatMessageItem,
} from '../../types/chat';
import {
  IconlyArrowLeft,
  IconlyChat,
  IconlyClose,
  IconlyDocument,
  IconlyImage,
  IconlySearch,
  IconlySend,
  IconlyTick,
} from '../Onboarding/IconlyIcons';
import './ChatWorkspace.css';

interface ChatWorkspaceProps {
  mode?: 'PAGE' | 'EMBEDDED';
}

const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Quản trị viên',
  INSTRUCTOR: 'Giảng viên',
  STUDENT: 'Học viên',
};

const formatRelativeTime = (iso: string): string => {
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();
    if (sameDay) {
      return d.toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    return d.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
    });
  } catch {
    return '';
  }
};

const formatMessageTime = (iso: string): string => {
  try {
    return new Date(iso).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
};

const formatDateGroup = (iso: string): string => {
  try {
    const d = new Date(iso);
    const now = new Date();
    if (
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear()
    ) {
      return 'Hôm nay';
    }
    return d.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return '';
  }
};

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const getAvatarFallback = (name: string, email?: string) =>
  `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(
    email || name || 'purrfect',
  )}`;

const isDirectCloudinaryImageUrl = (url: string, fileType: string): boolean => {
  if (fileType !== 'IMAGE') return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' && parsed.hostname === 'res.cloudinary.com'
    );
  } catch {
    return false;
  }
};

const ProtectedImageAttachment: React.FC<{
  messageId: string;
  index: number;
  attachment: ChatAttachment;
  onPreview: (url: string, name: string) => void;
}> = ({ messageId, index, attachment, onPreview }) => {
  const isDirectPublicCloudinary = isDirectCloudinaryImageUrl(
    attachment.url,
    attachment.fileType,
  );
  const [src, setSrc] = useState<string>(
    isDirectPublicCloudinary ? attachment.url : '',
  );

  useEffect(() => {
    if (isDirectPublicCloudinary) return;
    let revokedUrl = '';
    let active = true;
    chatApi
      .fetchProtectedAttachmentUrl(messageId, index, false)
      .then((blobUrl) => {
        if (!active) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        revokedUrl = blobUrl;
        setSrc(blobUrl);
      })
      .catch(() => {
        // Fallback nếu không tải được ảnh
      });
    return () => {
      active = false;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [messageId, index, isDirectPublicCloudinary]);

  if (!src) {
    return <div className="chat-att-image-loading">Đang tải hình ảnh...</div>;
  }

  return (
    <button
      type="button"
      className="chat-att-image-btn"
      onClick={() => onPreview(src, attachment.fileName)}
      title="Nhấn để phóng to"
    >
      <img src={src} alt={attachment.fileName} className="chat-att-image" />
    </button>
  );
};

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  mode = 'EMBEDDED',
}) => {
  const { user, isAuthenticated, isLoading, currentPath, navigate } = useAuth();
  const { socket, isConnected, setActiveConversationId, refreshUnreadCount } =
    useChat();
  const { showToast } = useToast();

  const [conversations, setConversations] = useState<ChatConversationItem[]>(
    [],
  );
  const [loadingList, setLoadingList] = useState(true);
  const { language } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedConvId, setSelectedConvId] = useState<string | null>(() => {
    try {
      const qs = new URLSearchParams(window.location.search);
      return qs.get('conversationId');
    } catch {
      return null;
    }
  });
  const [mobileShowThread, setMobileShowThread] = useState(false);

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [draftText, setDraftText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<
    ChatAttachment[]
  >([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [sending, setSending] = useState(false);
  const [typingUser, setTypingUser] = useState<string | null>(null);

  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    name: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remoteTypingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  // Sync URL query ?conversationId=
  useEffect(() => {
    try {
      const qPart = currentPath.includes('?')
        ? currentPath.split('?')[1]
        : window.location.search.replace(/^\?/, '');
      const cid = new URLSearchParams(qPart).get('conversationId');
      if (cid) {
        setSelectedConvId(cid);
        setMobileShowThread(true);
      }
    } catch {
      // ignore
    }
  }, [currentPath]);

  const loadConversations = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      setLoadingList(true);
      const res = await chatApi.getConversations({
        search: searchQuery,
      });
      setConversations(res.items);
      setSelectedConvId((prev) => {
        if (prev && res.items.some((c) => c._id === prev)) return prev;
        if (!prev && res.items.length > 0 && window.innerWidth >= 768) {
          return res.items[0]._id;
        }
        return prev;
      });
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Không thể tải danh sách hội thoại',
        'error',
      );
    } finally {
      setLoadingList(false);
    }
  }, [isAuthenticated, searchQuery, showToast]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c._id === selectedConvId) || null,
    [conversations, selectedConvId],
  );

  // Load message history when switching active conversation
  useEffect(() => {
    setActiveConversationId(selectedConvId);
    setTypingUser(null);

    if (!selectedConvId || !isAuthenticated) {
      setMessages([]);
      setHasMore(false);
      return;
    }

    let active = true;
    setLoadingMessages(true);

    chatApi
      .getMessages(selectedConvId, undefined, 30)
      .then((res) => {
        if (!active) return;
        setMessages(res.messages);
        setHasMore(res.hasMore);
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
        }, 50);
        return chatApi.markAsRead(selectedConvId).then(() => {
          if (!active) return;
          setConversations((prev) =>
            prev.map((c) =>
              c._id === selectedConvId ? { ...c, unreadCount: 0 } : c,
            ),
          );
          void refreshUnreadCount();
        });
      })
      .catch((err) => {
        if (!active) return;
        showToast(
          err instanceof Error ? err.message : 'Không thể tải tin nhắn',
          'error',
        );
      })
      .finally(() => {
        if (active) setLoadingMessages(false);
      });

    return () => {
      active = false;
      setActiveConversationId(null);
    };
  }, [
    selectedConvId,
    isAuthenticated,
    setActiveConversationId,
    refreshUnreadCount,
    showToast,
  ]);

  const supportChannel =
    activeConversation?.conversationType === 'SUPPORT' &&
    user?.role !== 'ADMIN';
  const peerKey = supportChannel
    ? 'ADMIN_SUPPORT'
    : activeConversation?.peer._id;
  type Presence = { key: string; online: boolean; lastSeenAt: string | null };
  const [presence, setPresence] = useState<
    (Presence & { session: string }) | null
  >(null);
  const session = `${socket?.id}:${selectedConvId}`;
  const peer =
    presence?.session === session && presence.key === peerKey ? presence : null;
  const presenceText = !isConnected
    ? 'Đang kết nối lại…'
    : !peer
      ? 'Chưa rõ trạng thái'
      : peer.online
        ? 'Trực tuyến'
        : peer.lastSeenAt
          ? 'Hoạt động lần cuối lúc ' +
            new Date(peer.lastSeenAt).toLocaleString('vi-VN', {
              hour: '2-digit',
              minute: '2-digit',
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
            })
          : 'Ngoại tuyến';

  useEffect(() => {
    if (!selectedConvId || !socket || !isConnected) return;
    const receivedUpdates = new Set<string>();
    const update = (data: Presence) => {
      receivedUpdates.add(data.key);
      setPresence({ ...data, session });
    };
    const snapshot = (data: Presence) => {
      if (!receivedUpdates.has(data.key)) setPresence({ ...data, session });
    };
    socket.on('chat:presence', update);
    socket.on('chat:presence:snapshot', snapshot);
    socket.emit('chat:conversation:join', { conversationId: selectedConvId });
    return () => {
      socket.off('chat:presence', update);
      socket.off('chat:presence:snapshot', snapshot);
      if (socket.connected)
        socket.emit('chat:conversation:leave', {
          conversationId: selectedConvId,
        });
    };
  }, [selectedConvId, socket, isConnected, session]);

  // Real-time Socket listeners
  useEffect(() => {
    if (!socket) return;

    const handleNewMessage = (payload: {
      conversationId: string;
      message: ChatMessageItem;
    }) => {
      const msg = payload?.message;
      if (!msg) return;

      if (payload.conversationId === selectedConvId) {
        setMessages((prev) => {
          if (prev.some((m) => m._id === msg._id)) return prev;
          return [...prev, msg];
        });
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 40);

        if (msg.senderId !== user?.id) {
          void chatApi.markAsRead(payload.conversationId).then(() => {
            void refreshUnreadCount();
          });
        }
      }

      // Cập nhật thứ tự và snippet ở cột danh sách hội thoại
      setConversations((prev) => {
        const idx = prev.findIndex((c) => c._id === payload.conversationId);
        if (idx === -1) {
          void loadConversations();
          return prev;
        }
        const target = prev[idx];
        const preview =
          msg.content ||
          (msg.attachments?.[0]?.fileType === 'IMAGE'
            ? '[Hình ảnh]'
            : `[Tệp: ${msg.attachments?.[0]?.fileName || 'đính kèm'}]`);
        const isViewing = payload.conversationId === selectedConvId;
        const isOwn = msg.senderId === user?.id;
        const isCoAdminReply =
          user?.role === 'ADMIN' && msg.senderRole === 'ADMIN';
        const updated: ChatConversationItem = {
          ...target,
          lastMessageText: preview,
          lastMessageAt: msg.createdAt,
          lastSenderId: msg.senderId,
          lastSenderRole: msg.senderRole,
          unreadCount:
            isViewing || isOwn || isCoAdminReply
              ? 0
              : (target.unreadCount || 0) + 1,
        };
        return [
          updated,
          ...prev.filter((c) => c._id !== payload.conversationId),
        ];
      });
    };

    const handleMessagesRead = (payload: {
      conversationId: string;
      readerId: string;
      readerRole?: string;
      readAt: string;
    }) => {
      if (
        payload.conversationId !== selectedConvId ||
        payload.readerId === user?.id
      ) {
        return;
      }
      // Không đánh dấu "Đã xem" tin nhắn của Admin khi chỉ có Admin khác mở hộp thư chung
      if (
        activeConversation?.conversationType === 'SUPPORT' &&
        user?.role === 'ADMIN' &&
        payload.readerRole === 'ADMIN'
      ) {
        return;
      }
      setMessages((prev) =>
        prev.map((m) => {
          const isTargetMsg =
            activeConversation?.conversationType === 'SUPPORT' &&
            user?.role === 'ADMIN' &&
            payload.readerRole !== 'ADMIN'
              ? m.senderRole === 'ADMIN'
              : m.senderId === user?.id;
          return isTargetMsg && !m.isRead
            ? { ...m, isRead: true, readAt: payload.readAt }
            : m;
        }),
      );
    };

    const handleUnreadSync = (payload: {
      conversationId?: string;
      unreadCount?: number;
    }) => {
      if (!payload?.conversationId || typeof payload.unreadCount !== 'number') {
        return;
      }
      setConversations((prev) =>
        prev.map((c) =>
          c._id === payload.conversationId
            ? {
                ...c,
                unreadCount:
                  c._id === selectedConvId ? 0 : payload.unreadCount!,
              }
            : c,
        ),
      );
    };

    const handleTyping = (payload: {
      conversationId: string;
      userId: string;
      fullName: string;
      isTyping: boolean;
    }) => {
      if (
        payload.conversationId !== selectedConvId ||
        payload.userId === user?.id
      ) {
        return;
      }
      if (payload.isTyping) {
        setTypingUser(payload.fullName || 'Đang nhập...');
        if (remoteTypingTimerRef.current) {
          clearTimeout(remoteTypingTimerRef.current);
        }
        remoteTypingTimerRef.current = setTimeout(() => {
          setTypingUser(null);
        }, 3000);
      } else {
        setTypingUser(null);
      }
    };

    socket.on('chat:message:new', handleNewMessage);
    socket.on('chat:messages:read', handleMessagesRead);
    socket.on('chat:typing', handleTyping);
    socket.on('chat:unread:update', handleUnreadSync);
    socket.on('chat:admin-unread:refresh', handleUnreadSync);

    return () => {
      socket.off('chat:message:new', handleNewMessage);
      socket.off('chat:messages:read', handleMessagesRead);
      socket.off('chat:typing', handleTyping);
      socket.off('chat:unread:update', handleUnreadSync);
      socket.off('chat:admin-unread:refresh', handleUnreadSync);
    };
  }, [
    socket,
    selectedConvId,
    activeConversation?.conversationType,
    user?.id,
    user?.role,
    loadConversations,
    refreshUnreadCount,
  ]);

  const handleLoadOlder = async () => {
    if (!selectedConvId || loadingOlder || messages.length === 0) return;
    try {
      setLoadingOlder(true);
      const oldestId = messages[0]._id;
      const res = await chatApi.getMessages(selectedConvId, oldestId, 30);
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m._id));
        const uniqueOlder = res.messages.filter((m) => !existingIds.has(m._id));
        return [...uniqueOlder, ...prev];
      });
      setHasMore(res.hasMore);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể tải thêm tin nhắn cũ',
        'error',
      );
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = 3 - pendingAttachments.length;
    if (remaining <= 0) {
      showToast('Chỉ được đính kèm tối đa 3 tệp mỗi tin nhắn', 'warning');
      return;
    }

    const toUpload = files.slice(0, remaining);
    try {
      setUploadingFile(true);
      for (const file of toUpload) {
        if (file.size > 10 * 1024 * 1024) {
          showToast(`Tệp "${file.name}" vượt quá giới hạn 10MB`, 'warning');
          continue;
        }
        const uploaded = await chatApi.uploadAttachment(file);
        setPendingAttachments((prev) => [...prev, uploaded]);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể tải tệp đính kèm',
        'error',
      );
    } finally {
      setUploadingFile(false);
    }
  };

  const emitTypingSignal = (isTyping: boolean) => {
    if (!socket || !isConnected || !selectedConvId) return;
    socket.emit('chat:typing', { conversationId: selectedConvId, isTyping });
  };

  const handleDraftChange = (val: string) => {
    setDraftText(val);
    emitTypingSignal(true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      emitTypingSignal(false);
    }, 1500);
  };

  const handleSendMessage = async () => {
    if (!selectedConvId || sending || uploadingFile) return;
    const text = draftText.trim();
    if (!text && pendingAttachments.length === 0) return;

    const attachmentsToSend = [...pendingAttachments];
    setSending(true);
    emitTypingSignal(false);

    try {
      let sentMsg: ChatMessageItem | undefined;
      if (socket && isConnected) {
        sentMsg = await new Promise<ChatMessageItem>((resolve, reject) => {
          socket.timeout(10000).emit(
            'chat:message:send',
            {
              conversationId: selectedConvId,
              content: text,
              attachments: attachmentsToSend,
            },
            (
              timeoutErr: Error | null,
              ack?: {
                success: boolean;
                data?: ChatMessageItem;
                message?: string;
              },
            ) => {
              if (timeoutErr) {
                reject(
                  new Error(
                    'Hết thời gian phản hồi kết nối. Vui lòng thử gửi lại.',
                  ),
                );
                return;
              }
              if (ack?.success && ack.data) {
                resolve(ack.data);
              } else {
                reject(new Error(ack?.message || 'Không thể gửi tin nhắn'));
              }
            },
          );
        });
      } else {
        sentMsg = await chatApi.sendMessage(selectedConvId, {
          content: text,
          attachments: attachmentsToSend,
        });
      }

      if (sentMsg) {
        const finalMsg = sentMsg;
        setMessages((prev) =>
          prev.some((m) => m._id === finalMsg._id) ? prev : [...prev, finalMsg],
        );
      }
      setDraftText('');
      setPendingAttachments([]);
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 40);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể gửi tin nhắn',
        'error',
      );
    } finally {
      setSending(false);
    }
  };

  const handleDownloadAttachment = async (
    messageId: string,
    index: number,
    fileName: string,
  ) => {
    try {
      const blobUrl = await chatApi.fetchProtectedAttachmentUrl(
        messageId,
        index,
        true,
      );
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể tải tệp đính kèm',
        'error',
      );
    }
  };

  if (!isLoading && !isAuthenticated) {
    return (
      <div className="chat-auth-guard">
        <div className="chat-auth-card">
          <IconlyChat size={42} color="#0056d2" />
          <h2>Đăng nhập để sử dụng Tin nhắn</h2>
          <p>
            Trao đổi trực tiếp với Giảng viên hoặc đội ngũ Hỗ trợ Purrfect ngay
            khi bạn đăng nhập.
          </p>
          <button
            type="button"
            className="chat-primary-btn"
            onClick={() => navigate('/login')}
          >
            Đăng nhập ngay
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`chat-workspace-shell ${
        mode === 'PAGE' ? 'chat-workspace-shell--page' : ''
      }`}
    >
      <div className="chat-workspace-card">
        {/* CỘT TRÁI: DANH SÁCH HỘI THOẠI */}
        <aside
          className={`chat-sidebar ${
            mobileShowThread && selectedConvId
              ? 'chat-sidebar--hidden-mobile'
              : ''
          }`}
        >
          <div className="chat-sidebar-top">
            <div className="chat-sidebar-title-row">
              <h2>{language === 'vi' ? 'Tin nhắn' : 'Messages'}</h2>
            </div>

            <div className="chat-search-box">
              <IconlySearch size={16} color="#94a3b8" />
              <input
                type="text"
                placeholder="Tìm theo tên, email hoặc khóa học..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          <div className="chat-conv-list">
            {loadingList ? (
              <div className="chat-list-state">Đang tải hội thoại...</div>
            ) : conversations.length === 0 ? (
              <div className="chat-list-state">
                <p>Chưa có cuộc trò chuyện nào.</p>
              </div>
            ) : (
              conversations.map((conv) => {
                const isSelected = conv._id === selectedConvId;
                return (
                  <button
                    key={conv._id}
                    type="button"
                    className={`chat-conv-item ${isSelected ? 'active' : ''} ${
                      conv.unreadCount > 0 ? 'unread' : ''
                    }`}
                    onClick={() => {
                      setSelectedConvId(conv._id);
                      setMobileShowThread(true);
                    }}
                  >
                    <img
                      src={
                        conv.peer.avatarUrl ||
                        getAvatarFallback(conv.peer.fullName, conv.peer.email)
                      }
                      alt={conv.peer.fullName}
                      className="chat-conv-avatar"
                    />
                    <div className="chat-conv-body">
                      <div className="chat-conv-row1">
                        <span className="chat-conv-name">
                          {conv.peer.fullName}
                        </span>
                        <span className="chat-conv-time">
                          {formatRelativeTime(conv.lastMessageAt)}
                        </span>
                      </div>
                      <div className="chat-conv-badges">
                        <span
                          className={`chat-role-tag role-${conv.peer.role.toLowerCase()}`}
                        >
                          {ROLE_LABELS[conv.peer.role] || conv.peer.role}
                        </span>
                        {conv.courseContext && (
                          <span
                            className="chat-course-chip"
                            title={conv.courseContext.title}
                          >
                            {conv.courseContext.title}
                          </span>
                        )}
                      </div>
                      <div className="chat-conv-row2">
                        <span className="chat-conv-snippet">
                          {conv.lastMessageText || 'Chưa có tin nhắn nào'}
                        </span>
                        {conv.unreadCount > 0 && (
                          <span className="chat-unread-badge">
                            {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* CỘT PHẢI: KHUNG TRÒ CHUYỆN */}
        <section
          className={`chat-thread-pane ${
            !mobileShowThread || !selectedConvId
              ? 'chat-thread-pane--hidden-mobile'
              : ''
          }`}
        >
          {!activeConversation ? (
            <div className="chat-empty-thread">
              <div className="chat-empty-icon">
                <IconlyChat size={44} color="#0056d2" />
              </div>
              <h3>Chọn một cuộc trò chuyện</h3>
            </div>
          ) : (
            <>
              <header className="chat-thread-header">
                <div className="chat-thread-peer">
                  <button
                    type="button"
                    className="chat-mobile-back"
                    onClick={() => setMobileShowThread(false)}
                    aria-label="Quay lại danh sách"
                  >
                    <IconlyArrowLeft size={18} color="currentColor" />
                  </button>
                  <img
                    src={
                      activeConversation.peer.avatarUrl ||
                      getAvatarFallback(
                        activeConversation.peer.fullName,
                        activeConversation.peer.email,
                      )
                    }
                    alt={activeConversation.peer.fullName}
                    className="chat-thread-avatar"
                  />
                  <div>
                    <div className="chat-thread-name-row">
                      <h3>{activeConversation.peer.fullName}</h3>
                      <span
                        className={`chat-role-tag role-${activeConversation.peer.role.toLowerCase()}`}
                      >
                        {ROLE_LABELS[activeConversation.peer.role]}
                      </span>
                    </div>
                    <p className="chat-thread-subtitle">
                      {activeConversation.conversationType === 'SUPPORT' &&
                      user?.role !== 'ADMIN'
                        ? 'Kênh hỗ trợ chung của Quản trị viên Purrfect'
                        : activeConversation.peer.email}
                      {' • '}
                      <span
                        className={`chat-conn-dot ${
                          isConnected && peer?.online ? 'online' : 'offline'
                        }`}
                      >
                        {presenceText}
                      </span>
                    </p>
                  </div>
                </div>

                {activeConversation.courseContext && (
                  <button
                    type="button"
                    className="chat-thread-course-link"
                    onClick={() =>
                      navigate(
                        `/courses/${activeConversation.courseContext!.slug || activeConversation.courseContext!._id}`,
                      )
                    }
                  >
                    Khóa học: {activeConversation.courseContext.title} →
                  </button>
                )}
              </header>

              <div className="chat-messages-scroll">
                {hasMore && (
                  <div className="chat-load-more-wrap">
                    <button
                      type="button"
                      className="chat-load-more-btn"
                      disabled={loadingOlder}
                      onClick={() => void handleLoadOlder()}
                    >
                      {loadingOlder ? 'Đang tải...' : 'Tải tin nhắn cũ hơn'}
                    </button>
                  </div>
                )}

                {loadingMessages ? (
                  <div className="chat-list-state">Đang tải tin nhắn...</div>
                ) : messages.length === 0 ? (
                  <div className="chat-thread-welcome">
                    Hãy gửi lời chào để bắt đầu trao đổi với{' '}
                    <strong>{activeConversation.peer.fullName}</strong>.
                  </div>
                ) : (
                  messages.map((msg, idx) => {
                    const isOwn = msg.senderId === user?.id;
                    const prevMsg = idx > 0 ? messages[idx - 1] : null;
                    const showDate =
                      !prevMsg ||
                      formatDateGroup(prevMsg.createdAt) !==
                        formatDateGroup(msg.createdAt);
                    const isLastOwn =
                      isOwn &&
                      idx ===
                        messages
                          .map((m, i) => (m.senderId === user?.id ? i : -1))
                          .reduce((a, b) => Math.max(a, b), -1);

                    return (
                      <React.Fragment key={msg._id}>
                        {showDate && (
                          <div className="chat-date-divider">
                            <span>{formatDateGroup(msg.createdAt)}</span>
                          </div>
                        )}
                        <div
                          className={`chat-msg-row ${isOwn ? 'own' : 'peer'}`}
                        >
                          {!isOwn && (
                            <img
                              src={
                                msg.senderAvatarUrl ||
                                getAvatarFallback(msg.senderName)
                              }
                              alt={msg.senderName}
                              className="chat-msg-avatar"
                            />
                          )}
                          <div className="chat-msg-col">
                            {!isOwn && (
                              <div className="chat-msg-sender-meta">
                                <span className="chat-msg-sender-name">
                                  {msg.senderName}
                                </span>
                                <span className="chat-msg-sender-role">
                                  {ROLE_LABELS[msg.senderRole]}
                                </span>
                              </div>
                            )}

                            {msg.courseContext && (
                              <div className="chat-msg-course-tag">
                                Về khóa học: {msg.courseContext.title}
                              </div>
                            )}

                            <div className="chat-msg-bubble">
                              {msg.content && (
                                <p className="chat-msg-text">{msg.content}</p>
                              )}
                              {msg.attachments?.length > 0 && (
                                <div className="chat-msg-attachments">
                                  {msg.attachments.map((att, aIdx) =>
                                    att.fileType === 'IMAGE' ? (
                                      <ProtectedImageAttachment
                                        key={`${msg._id}-${aIdx}`}
                                        messageId={msg._id}
                                        index={aIdx}
                                        attachment={att}
                                        onPreview={(url, name) =>
                                          setLightboxImage({ url, name })
                                        }
                                      />
                                    ) : (
                                      <button
                                        key={`${msg._id}-${aIdx}`}
                                        type="button"
                                        className="chat-att-file-btn"
                                        onClick={() =>
                                          void handleDownloadAttachment(
                                            msg._id,
                                            aIdx,
                                            att.fileName,
                                          )
                                        }
                                      >
                                        <IconlyDocument
                                          size={16}
                                          color="currentColor"
                                        />
                                        <span className="chat-att-file-name">
                                          {att.fileName}
                                        </span>
                                        <span className="chat-att-file-size">
                                          ({formatFileSize(att.size)})
                                        </span>
                                      </button>
                                    ),
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="chat-msg-foot">
                              <span>{formatMessageTime(msg.createdAt)}</span>
                              {isLastOwn && msg.isRead && (
                                <span className="chat-read-receipt">
                                  <IconlyTick size={12} color="#0056d2" /> Đã
                                  xem
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })
                )}

                {typingUser && (
                  <div className="chat-typing-indicator">
                    {typingUser} đang soạn tin nhắn...
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {pendingAttachments.length > 0 && (
                <div className="chat-pending-attachments">
                  {pendingAttachments.map((att, idx) => (
                    <div key={idx} className="chat-pending-chip">
                      <span>{att.fileName}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachments((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                        aria-label="Gỡ tệp"
                      >
                        <IconlyClose size={12} color="currentColor" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <footer className="chat-composer">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.doc,.docx,.txt,.zip"
                  style={{ display: 'none' }}
                  onChange={(e) => void handleFileChange(e)}
                />
                <button
                  type="button"
                  className="chat-attach-btn"
                  disabled={uploadingFile || pendingAttachments.length >= 3}
                  onClick={() => fileInputRef.current?.click()}
                  title="Đính kèm ảnh hoặc tài liệu (tối đa 10MB)"
                >
                  <IconlyImage size={20} color="currentColor" />
                </button>
                <textarea
                  rows={1}
                  className="chat-composer-input"
                  placeholder={
                    uploadingFile
                      ? 'Đang tải tệp lên...'
                      : 'Nhập tin nhắn... (Enter để gửi, Shift+Enter xuống dòng)'
                  }
                  value={draftText}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendMessage();
                    }
                  }}
                />
                <button
                  type="button"
                  className="chat-send-btn"
                  disabled={
                    sending ||
                    uploadingFile ||
                    (!draftText.trim() && pendingAttachments.length === 0)
                  }
                  onClick={() => void handleSendMessage()}
                  aria-label="Gửi tin nhắn"
                >
                  <IconlySend size={18} color="#ffffff" />
                </button>
              </footer>
            </>
          )}
        </section>
      </div>

      {/* LIGHTBOX XEM ẢNH */}
      {lightboxImage && (
        <div className="chat-modal-backdrop">
          <button
            type="button"
            aria-label="Đóng ảnh"
            onClick={() => setLightboxImage(null)}
            style={{
              position: 'absolute',
              inset: 0,
              background: 'transparent',
              border: 0,
            }}
          />
          <div className="chat-lightbox-box">
            <img src={lightboxImage.url} alt={lightboxImage.name} />
            <button
              type="button"
              className="chat-lightbox-close"
              onClick={() => setLightboxImage(null)}
            >
              <IconlyClose size={20} color="#ffffff" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
