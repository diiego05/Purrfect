import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { useChat } from '../../context/ChatContext';
import { toast } from '../../context/ToastContext';
import { discussionApi } from '../../services/discussionApi';
import type { NotificationItem } from '../../types/discussion';
import {
  IconlyChat,
  IconlyPlay,
  IconlyGraph,
  IconlyLogout,
  IconlyHome,
  IconlyUserGroup,
  IconlyStar,
  IconlyShield,
  IconlyWork,
  IconlyWallet,
  IconlyDiscount,
  IconlySend,
  IconlyArrowLeft,
  IconlyArrowRight,
  IconlyBell,
} from '../Onboarding/IconlyIcons';
import './InstructorLayout.css';

interface InstructorLayoutProps {
  children: React.ReactNode;
  activeTab?:
    | 'courses'
    | 'analytics'
    | 'students'
    | 'grading'
    | 'reviews'
    | 'withdrawals'
    | 'refunds'
    | 'messages'
    | 'notifications';
  pageTitle?: string;
  onQuickCreate?: () => void;
}

export const InstructorLayout: React.FC<InstructorLayoutProps> = ({
  children,
  activeTab = 'courses',
  pageTitle = 'Quản lý khóa học',
}) => {
  const { user, isAuthenticated, isLoading, logout, navigate } = useAuth();
  const { totalUnreadCount } = useChat();
  const [discussionUnreadCount, setDiscussionUnreadCount] = React.useState(0);
  const [discussionNotifications, setDiscussionNotifications] = React.useState<
    NotificationItem[]
  >([]);
  const [isNotificationBellOpen, setIsNotificationBellOpen] =
    React.useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = React.useState(
    () => window.innerWidth <= 1024,
  );

  React.useEffect(() => {
    if (!isAuthenticated || !user) {
      setDiscussionUnreadCount(0);
      return;
    }

    let active = true;
    const loadUnreadDiscussions = async () => {
      try {
        const result = await discussionApi.getNotifications();
        if (!active || !result.success) return;
        const discussionItems = (result.data || []).filter(
          (item) => item.type === 'NEW_QUESTION' || item.type === 'NEW_REPLY',
        );
        setDiscussionNotifications(discussionItems);
        setDiscussionUnreadCount(
          discussionItems.filter((item) => !item.isRead).length,
        );
      } catch {
        // Thông báo không được phép chặn việc sử dụng dashboard.
      }
    };

    void loadUnreadDiscussions();
    const timer = window.setInterval(() => void loadUnreadDiscussions(), 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isAuthenticated, user]);

  const handleReadDiscussionNotification = async (
    notification: NotificationItem,
  ) => {
    const slug = notification.courseId?.slug;
    if (slug && notification.lectureId) {
      const params = new URLSearchParams({ lectureId: notification.lectureId });
      if (notification.discussionId) {
        params.set('discussionId', notification.discussionId);
      }
      setIsNotificationBellOpen(false);
      navigate(`/learning/${encodeURIComponent(slug)}?${params}`);
    } else {
      toast.warning('Không tìm thấy bài giảng của thông báo này.');
      return;
    }
    if (notification.isRead) return;
    setDiscussionNotifications((items) =>
      items.map((item) =>
        item._id === notification._id ? { ...item, isRead: true } : item,
      ),
    );
    setDiscussionUnreadCount((count) => Math.max(0, count - 1));
    try {
      await discussionApi.markNotificationAsRead(notification._id);
    } catch {
      setDiscussionNotifications((items) =>
        items.map((item) =>
          item._id === notification._id ? { ...item, isRead: false } : item,
        ),
      );
      setDiscussionUnreadCount((count) => count + 1);
    }
  };

  if (isLoading) {
    return (
      <div className="instructor-guard-container">
        <div className="instructor-guard-spinner" />
        <p>Đang kiểm tra quyền truy cập Giảng viên...</p>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="instructor-guard-container">
        <div className="instructor-guard-card">
          <div className="instructor-guard-icon unauth">
            <IconlyShield size={36} color="#059669" />
          </div>
          <h2>Yêu cầu đăng nhập Giảng viên</h2>
          <p>
            Bảng điều khiển Giảng viên yêu cầu đăng nhập bằng tài khoản Giảng
            viên hoặc Quản trị viên để truy cập.
          </p>
          <button
            type="button"
            className="btn-instructor-guard-primary"
            onClick={() => navigate('/login')}
          >
            Đăng nhập ngay
          </button>
        </div>
      </div>
    );
  }

  if (user.role !== 'INSTRUCTOR' && user.role !== 'ADMIN') {
    return (
      <div className="instructor-guard-container">
        <div className="instructor-guard-card">
          <div className="instructor-guard-icon forbidden">
            <IconlyWork size={36} color="#d97706" />
          </div>
          <h2>Chức năng dành riêng cho Giảng viên</h2>
          <p>
            Tài khoản hiện tại của bạn là Học viên. Để tạo khóa học và quản lý
            hoạt động giảng dạy trên Purrfect, vui lòng nộp hồ sơ tham gia
            Chương trình Giảng viên Đối tác.
          </p>
          <div className="instructor-guard-actions">
            <button
              type="button"
              className="btn-instructor-guard-primary"
              onClick={() => navigate('/instructor/apply')}
            >
              Đăng ký làm Giảng viên
            </button>
            <button
              type="button"
              className="btn-instructor-guard-secondary"
              onClick={() => navigate('/')}
            >
              Về Trang chủ
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`instructor-layout-root ${isSidebarCollapsed ? 'instructor-layout-collapsed' : ''}`}
    >
      {/* Sidebar */}
      <aside className="instructor-sidebar">
        <div className="instructor-sidebar-header">
          <div
            className="instructor-brand"
            onClick={() => navigate('/instructor/courses')}
            role="button"
            tabIndex={0}
          >
            <img
              src="/logo.svg"
              alt="Purrfect"
              className="instructor-brand-logo-img"
            />
            <span className="instructor-brand-badge">Giảng viên</span>
          </div>
        </div>
        <button
          type="button"
          className="instructor-sidebar-toggle"
          aria-label={
            isSidebarCollapsed
              ? 'Mở rộng thanh điều hướng'
              : 'Thu gọn thanh điều hướng'
          }
          aria-expanded={!isSidebarCollapsed}
          title={isSidebarCollapsed ? 'Mở rộng' : 'Thu gọn'}
          onClick={() => setIsSidebarCollapsed((collapsed) => !collapsed)}
        >
          {isSidebarCollapsed ? (
            <IconlyArrowRight size={16} color="currentColor" />
          ) : (
            <IconlyArrowLeft size={16} color="currentColor" />
          )}
        </button>

        <nav className="instructor-sidebar-nav">
          <div className="instructor-nav-section-label">Quản lý giảng dạy</div>

          <button
            type="button"
            className={`instructor-nav-item ${activeTab === 'courses' ? 'active' : ''}`}
            title="Khóa học của tôi"
            onClick={() => navigate('/instructor/courses')}
          >
            <div className="instructor-nav-icon">
              <IconlyPlay size={18} color="currentColor" />
            </div>
            <span>Khóa học của tôi</span>
          </button>

          <div className="instructor-nav-section-label">
            Hiệu suất & Học viên
          </div>

          <button
            type="button"
            className={`instructor-nav-item ${activeTab === 'analytics' ? 'active' : ''}`}
            title="Thống kê"
            onClick={() => navigate('/instructor/statistics')}
          >
            <div className="instructor-nav-icon">
              <IconlyGraph size={18} color="currentColor" />
            </div>
            <span>Thống kê</span>
          </button>

          <button
            type="button"
            className={`instructor-nav-item ${activeTab === 'students' ? 'active' : ''}`}
            title="Học viên ghi danh"
            onClick={() => navigate('/instructor/students')}
          >
            <div className="instructor-nav-icon">
              <IconlyUserGroup size={18} color="currentColor" />
            </div>
            <span>Học viên ghi danh</span>
          </button>

          <button
            type="button"
            className={`instructor-nav-item ${activeTab === 'reviews' ? 'active' : ''}`}
            title="Đánh giá"
            onClick={() => navigate('/instructor/reviews')}
          >
            <div className="instructor-nav-icon">
              <IconlyStar size={18} color="currentColor" />
            </div>
            <span>Đánh giá</span>
          </button>

          <button
            type="button"
            className={`instructor-nav-item ${activeTab === 'notifications' ? 'active' : ''}`}
            title="Thông báo"
            onClick={() => navigate('/instructor/notifications')}
          >
            <div className="instructor-nav-icon">
              <IconlySend size={18} color="currentColor" />
            </div>
            <span>Thông báo</span>
          </button>

          <button
            type="button"
            className={`instructor-nav-item ${activeTab === 'messages' ? 'active' : ''}`}
            title="Tin nhắn"
            onClick={() => navigate('/instructor/messages')}
          >
            <div className="instructor-nav-icon">
              <IconlyChat size={18} color="currentColor" />
            </div>
            <span style={{ flex: 1, textAlign: 'left' }}>Tin nhắn</span>
            {totalUnreadCount > 0 && (
              <span
                style={{
                  background: '#dc2626',
                  color: '#fff',
                  borderRadius: '999px',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  padding: '1px 7px',
                }}
              >
                {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
              </span>
            )}
          </button>

          <div className="instructor-nav-section-label">
            Tài chính & Doanh thu
          </div>

          <button
            type="button"
            className={`instructor-nav-item ${activeTab === 'withdrawals' ? 'active' : ''}`}
            title="Quản lý Rút tiền"
            onClick={() => navigate('/instructor/withdrawals')}
          >
            <div className="instructor-nav-icon">
              <IconlyWallet size={18} color="currentColor" />
            </div>
            <span>Quản lý Rút tiền</span>
          </button>

          <button
            type="button"
            className={`instructor-nav-item ${activeTab === 'refunds' ? 'active' : ''}`}
            title="Nhật ký Hoàn trả"
            onClick={() => navigate('/instructor/refunds')}
          >
            <div className="instructor-nav-icon">
              <IconlyDiscount size={18} color="currentColor" />
            </div>
            <span>Nhật ký Hoàn trả</span>
          </button>
        </nav>

        <div className="instructor-sidebar-footer">
          <div className="instructor-user-info">
            <img
              src={
                user?.avatarUrl ||
                `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(user?.email || 'instructor@purrfect.com')}`
              }
              alt="Instructor Avatar"
              className="instructor-user-avatar"
            />
            <div className="instructor-user-meta">
              <span className="instructor-user-name">
                {user?.fullName || user?.email || 'Giảng viên'}
              </span>
              <span className="instructor-user-role">INSTRUCTOR</span>
            </div>
          </div>
          <button
            type="button"
            className="instructor-btn-logout"
            title="Đăng xuất"
            onClick={logout}
          >
            <IconlyLogout size={18} color="currentColor" />
          </button>
        </div>
      </aside>

      {!isSidebarCollapsed && (
        <button
          type="button"
          className="instructor-sidebar-backdrop"
          aria-label="Đóng menu giảng viên"
          onClick={() => setIsSidebarCollapsed(true)}
        />
      )}

      {/* Main Container */}
      <div className="instructor-main-container">
        <header className="instructor-topbar">
          <div className="instructor-topbar-left">
            <button
              type="button"
              className="instructor-mobile-nav-toggle"
              aria-label={
                isSidebarCollapsed
                  ? 'Mở menu giảng viên'
                  : 'Đóng menu giảng viên'
              }
              aria-expanded={!isSidebarCollapsed}
              onClick={() => setIsSidebarCollapsed((collapsed) => !collapsed)}
            >
              <span aria-hidden="true">☰</span>
            </button>
            <div className="instructor-breadcrumbs">
              <span>Giảng viên</span>
              <span>/</span>
              <span className="instructor-breadcrumb-active">{pageTitle}</span>
            </div>
          </div>

          <div className="instructor-topbar-right">
            <div className="instructor-notification-bell-wrap">
              <button
                type="button"
                className="instructor-notification-bell"
                aria-label="Thông báo thảo luận"
                aria-expanded={isNotificationBellOpen}
                onClick={() => setIsNotificationBellOpen((open) => !open)}
              >
                <IconlyBell size={20} color="currentColor" />
                {discussionUnreadCount > 0 && (
                  <span className="instructor-notification-badge">
                    {discussionUnreadCount > 99 ? '99+' : discussionUnreadCount}
                  </span>
                )}
              </button>
              {isNotificationBellOpen && (
                <div className="instructor-notification-dropdown">
                  <div className="instructor-notification-dropdown-heading">
                    <strong>Thảo luận từ học viên</strong>
                    <span>{discussionUnreadCount} chưa đọc</span>
                  </div>
                  {discussionNotifications.length === 0 ? (
                    <p>Chưa có thông báo thảo luận mới.</p>
                  ) : (
                    <div className="instructor-notification-dropdown-list">
                      {discussionNotifications
                        .slice(0, 8)
                        .map((notification) => (
                          <button
                            key={notification._id}
                            type="button"
                            className={notification.isRead ? '' : 'unread'}
                            onClick={() =>
                              void handleReadDiscussionNotification(
                                notification,
                              )
                            }
                          >
                            <strong>{notification.title}</strong>
                            <span>{notification.message}</span>
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              className="instructor-btn-return-home"
              onClick={() => navigate('/')}
            >
              <IconlyHome size={16} color="currentColor" />
              <span>Về trang chủ</span>
            </button>
          </div>
        </header>

        <main className="instructor-content-body">{children}</main>
      </div>
    </div>
  );
};
