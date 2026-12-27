import { useState, useEffect, useRef, Fragment, type MouseEvent } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useChatbot } from '../../context/ChatbotContext';
import { aiChatApi } from '../../services/aiChatApi';
import type { ChatMessage, ChatSuggestedCourse } from '../../types/aiChat';
import {
  IconlyArrowRight,
  IconlyAward,
  IconlyBot,
  IconlyDocument,
  IconlyInfoCircle,
  IconlySend,
} from '../Onboarding/IconlyIcons';
import './ChatbotWidget.css';

let msgSeq = 0;
const getMsgId = (prefix: string) => `${prefix}_${++msgSeq}`;

const DEFAULT_QUICK_SUGGESTIONS = [
  'Gợi ý khóa học cho người mới bắt đầu',
  'Chính sách hoàn tiền như thế nào?',
  'Làm sao để nhận chứng chỉ?',
  'Có khóa học miễn phí nào không?',
  'Gợi ý lộ trình học lập trình Web',
];

export const ChatbotWidget = () => {
  const { navigate } = useAuth();
  const { isOpen, closeChat, inputText, setInputText } = useChatbot();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>(
    DEFAULT_QUICK_SUGGESTIONS,
  );
  const [fallbackInfo, setFallbackInfo] = useState<{
    message: string;
    supportEmail?: string;
  } | null>(null);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isOpen) inputRef.current?.focus({ preventScroll: true });
  }, [isOpen]);

  useEffect(() => {
    const log = logRef.current;
    if (isOpen && log) log.scrollTop = messages.length ? log.scrollHeight : 0;
  }, [messages, isOpen]);

  // Tải danh sách câu hỏi gợi ý nhanh
  useEffect(() => {
    let cancelled = false;

    const fetchSuggestions = async () => {
      try {
        const suggRes = await aiChatApi.getSuggestions();
        if (
          !cancelled &&
          suggRes.success &&
          suggRes.data &&
          suggRes.data.length > 0
        ) {
          setSuggestions(suggRes.data);
        }
      } catch {
        // Sử dụng mặc định nếu lỗi
      }
    };

    fetchSuggestions();

    return () => {
      cancelled = true;
    };
  }, []);

  // Xử lý gửi tin nhắn dạng Server-Sent Events (SSE) Token Streaming (< 3s)
  const handleSendMessage = async (textToSend?: string) => {
    const query = (textToSend || inputText).trim();
    if (!query || isLoading) return;

    const userMsgId = getMsgId('user');
    const newUserMsg: ChatMessage = {
      id: userMsgId,
      role: 'user',
      content: query,
      timestamp: new Date(),
    };

    const assistantMsgId = getMsgId('ai');
    const newAssistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, newUserMsg, newAssistantMsg]);
    setInputText('');
    setIsLoading(true);
    setFallbackInfo(null);

    await aiChatApi.sendMessageStream(query, {
      onToken: (token) => {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMsgId
              ? { ...msg, content: msg.content + token }
              : msg,
          ),
        );
      },
      onDone: ({ suggestedCourses }) => {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMsgId ? { ...msg, suggestedCourses } : msg,
          ),
        );
        setIsLoading(false);
      },
      onError: (errorMessage) => {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMsgId
              ? {
                  ...msg,
                  content: [
                    msg.content,
                    errorMessage || 'Trợ lý AI đang bận phản hồi.',
                  ]
                    .filter(Boolean)
                    .join('\n\n'),
                }
              : msg,
          ),
        );
        setFallbackInfo({
          message: errorMessage || 'Dịch vụ AI đang gặp gián đoạn tạm thời.',
          supportEmail: 'support@purrfect.com',
        });
        setIsLoading(false);
      },
    });
  };

  // Nhấn Enter để gửi
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleLinkClick = (e: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (
      href.startsWith('/') ||
      href.startsWith(window.location.origin) ||
      /^(?:https?:\/\/[^/]+)?\/courses\/[^/\s]+/.test(href)
    ) {
      e.preventDefault();
      const internalPath = href.replace(/^https?:\/\/[^/]+/, '');
      navigate(
        internalPath.startsWith('/') ? internalPath : `/${internalPath}`,
      );
    }
  };

  // Định dạng nội dung tin nhắn dạng Markdown cơ bản (đậm, link markdown, link thô)
  const renderFormattedLine = (line: string, lineKey: number) => {
    const tokenRegex =
      /(\[[^\]]+\]\([^)]+\)|\*\*.*?\*\*|https?:\/\/[^\s<)]+|\/courses\/[a-zA-Z0-9_-]+)/g;
    const parts = line.split(tokenRegex);

    return (
      <span key={lineKey} className="chatbot-text-line">
        {parts.map((part, pIdx) => {
          if (!part) return null;

          const mdMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
          if (mdMatch) {
            const [, label, href] = mdMatch;
            return (
              <a
                key={pIdx}
                href={href}
                className="chatbot-inline-link"
                onClick={(e) => handleLinkClick(e, href)}
              >
                {label}
              </a>
            );
          }

          if (
            part.startsWith('**') &&
            part.endsWith('**') &&
            part.length >= 4
          ) {
            return <strong key={pIdx}>{part.slice(2, -2)}</strong>;
          }

          if (
            part.startsWith('http://') ||
            part.startsWith('https://') ||
            part.startsWith('/courses/')
          ) {
            return (
              <a
                key={pIdx}
                href={part}
                className="chatbot-inline-link"
                onClick={(e) => handleLinkClick(e, part)}
              >
                {part}
              </a>
            );
          }

          return part;
        })}
      </span>
    );
  };

  const renderFormattedText = (text: string) => {
    const lines = text.split('\n');
    return lines.map((line, idx) => (
      <Fragment key={idx}>
        {renderFormattedLine(line, idx)}
        {idx < lines.length - 1 && <br />}
      </Fragment>
    ));
  };

  if (!isOpen) return null;

  const prompts = (
    <div className="chatbot-prompts">
      {suggestions.map((question, index) => (
        <button
          key={index}
          disabled={isLoading}
          onClick={() => handleSendMessage(question)}
        >
          {question}
        </button>
      ))}
    </div>
  );

  return (
    <main
      className="chatbot-page"
      aria-labelledby="chatbot-header-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing)
          closeChat();
      }}
    >
      <section className="chatbot-main">
        <div
          ref={logRef}
          className="chatbot-messages"
          role="log"
          aria-live="polite"
        >
          <div className="chatbot-intro">
            <h1 className="chatbot-title" id="chatbot-header-title">
              Hôm nay bạn muốn học gì?
            </h1>
            <p>
              Chào bạn, mình là Purrfect AI. Mình có thể giúp bạn chọn khóa học,
              lên lộ trình học tập hoặc giải đáp thắc mắc về chứng chỉ và học
              phí.
            </p>
            <p>Bạn có thể bắt đầu với một trong những câu hỏi sau.</p>
            {prompts}
          </div>
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`chatbot-message-row chatbot-message-row--${msg.role}`}
            >
              {msg.role === 'assistant' && (
                <div className="chatbot-msg-avatar" aria-hidden="true">
                  <IconlyBot size={18} color="#3a606e" />
                </div>
              )}

              <div className="chatbot-msg-content-wrapper">
                <div className={`chatbot-bubble chatbot-bubble--${msg.role}`}>
                  {msg.content ? (
                    <>
                      {renderFormattedText(msg.content)}
                      {isLoading &&
                        msg.role === 'assistant' &&
                        msg.id === messages[messages.length - 1]?.id && (
                          <span className="chatbot-streaming-cursor">▍</span>
                        )}
                    </>
                  ) : (
                    <div className="chatbot-bubble--loading">
                      <span className="chatbot-dot"></span>
                      <span className="chatbot-dot"></span>
                      <span className="chatbot-dot"></span>
                    </div>
                  )}
                </div>

                {/* Danh sách thẻ khóa học gợi ý */}
                {msg.suggestedCourses && msg.suggestedCourses.length > 0 && (
                  <div className="chatbot-courses-container">
                    <span className="chatbot-courses-label">
                      <IconlyAward size={15} color="#3a606e" />
                      <span>Khóa học phù hợp gợi ý cho bạn:</span>
                    </span>
                    <div className="chatbot-courses-list">
                      {msg.suggestedCourses.map((c: ChatSuggestedCourse) => (
                        <div key={c._id} className="chatbot-course-card">
                          {c.thumbnailUrl ? (
                            <img
                              src={c.thumbnailUrl}
                              alt={c.title}
                              className="chatbot-course-thumb"
                            />
                          ) : (
                            <div className="chatbot-course-thumb-placeholder">
                              <IconlyDocument size={22} color="#3a606e" />
                            </div>
                          )}
                          <div className="chatbot-course-info">
                            <div
                              className="chatbot-course-title"
                              title={c.title}
                            >
                              {c.title}
                            </div>
                            <div className="chatbot-course-meta">
                              {c.level && (
                                <span className="chatbot-course-level">
                                  {c.level}
                                </span>
                              )}
                              <span className="chatbot-course-price">
                                {c.price === 0
                                  ? 'Miễn phí'
                                  : `${(c.discountPrice || c.price || 0).toLocaleString('vi-VN')}đ`}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="chatbot-course-btn"
                              onClick={() => {
                                const target = (c.slug || c._id || '').replace(
                                  /^\/+/,
                                  '',
                                );
                                if (!target) return;
                                navigate(
                                  target.startsWith('courses/')
                                    ? `/${target}`
                                    : `/courses/${encodeURIComponent(target)}`,
                                );
                              }}
                            >
                              <span>Xem chi tiết</span>
                              <IconlyArrowRight
                                size={13}
                                color="currentColor"
                              />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <span className="chatbot-msg-time">
                  {new Date(msg.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            </div>
          ))}

          {/* Fallback trợ giúp khi gặp Exception 3a */}
          {fallbackInfo && (
            <div className="chatbot-fallback-box">
              <div className="chatbot-fallback-title">
                <IconlyInfoCircle size={15} color="currentColor" />
                <span>Cần thêm hỗ trợ trực tiếp?</span>
              </div>
              <p className="chatbot-fallback-desc">
                Bạn có thể gửi câu hỏi tới email{' '}
                <strong>
                  {fallbackInfo.supportEmail || 'support@purrfect.com'}
                </strong>{' '}
                để được đội ngũ CSKH phản hồi trực tiếp.
              </p>
              <button
                type="button"
                className="chatbot-fallback-btn"
                onClick={() => {
                  navigate('/');
                }}
              >
                Khám phá danh mục khóa học nổi bật
              </button>
            </div>
          )}
        </div>

        <div className="chatbot-compose">
          <div className="chatbot-input-container">
            <textarea
              ref={inputRef}
              rows={2}
              className="chatbot-input"
              placeholder="Hỏi Purrfect AI về khóa học, lộ trình…"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={handleKeyDown}
              aria-label="Nội dung câu hỏi tư vấn"
            />
            <button
              className="chatbot-send-btn"
              onClick={() => handleSendMessage()}
              disabled={!inputText.trim() || isLoading}
              aria-label="Gửi tin nhắn"
            >
              <IconlySend size={21} color="currentColor" />
            </button>
          </div>
          <small>
            AI có thể trả lời sai. Bạn nhớ kiểm tra thông tin quan trọng nhé.
          </small>
        </div>
      </section>
    </main>
  );
};
