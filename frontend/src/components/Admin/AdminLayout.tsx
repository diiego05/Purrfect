import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { useChat } from '../../context/ChatContext';
import { discussionApi } from '../../services/discussionApi';
import type { NotificationItem } from '../../types/discussion';
import {
  IconlyCategory,
  IconlyChat,
  IconlyDiscount,
  IconlySetting,
  IconlyUserGroup,
  IconlyLogout,
  IconlyHome,
  IconlyTick,
  IconlyShield,
  IconlyWork,
  IconlyGraph,
  IconlyArrowLeft,
  IconlyArrowRight,
  IconlyBell,
} from '../Onboarding/IconlyIcons';
import './AdminLayout.css';

interface AdminLayoutProps {
  children: React.ReactNode;
  activeTab?:
    | 'categories'
    | 'system-configs'
    | 'coupons'
    | 'users'
    | 'course-approvals'
    | 'refunds'
    | 'moderation'
    | 'instructor-applications'
    | 'statistics'
    | 'messages';
  pageTitle?: string;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  children,
  activeTab = 'categories',
  pageTitle = 'Quản lý danh mục',
}) => {
  const { user, isAuthenticated, isLoading, logout, navigate } = useAuth();
  const { totalUnreadCount } = useChat();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = React.useState(
    () => window.innerWidth <= 768,
  );
  const [adminNotifications, setAdminNotifications] = React.useState<
    NotificationItem[]
  >([]);
  const [isNotificationMenuOpen, setIsNotificationMenuOpen] =
    React.useState(false);

  React.useEffect(() => {
    if (!isAuthenticated || user?.role !== 'ADMIN') {
      setAdminNotifications([]);
      return;
    }

    let isActive = true;
    const loadAdminNotifications = async () => {
      try {
        const result = await discussionApi.getNotifications();
        if (!isActive || !result.success) return;
        setAdminNotifications(
          (result.data || []).filter(
            (notification) =>
              notification.type === 'COURSE_APPROVAL_REQUESTED' ||
              notification.type === 'COURSE_COMPLETED' ||
              notification.type === 'NEW_REFUND_REQUEST' ||
              notification.type === 'REFUND_REQUEST_CANCELLED',
          ),
        );
      } catch {
        // Notification loading should not block the admin workspace.
      }
    };

    void loadAdminNotifications();
    const timer = window.setInterval(
      () => void loadAdminNotifications(),
      30000,
    );
    return () => {
      isActive = false;
      window.clearInterval(timer);
    };
  }, [isAuthenticated, user]);

  const unreadAdminNotifications = adminNotifications.filter(
    (notification) => !notification.isRead,
  ).length;

  const handleAdminNotificationClick = async (
    notification: NotificationItem,
  ) => {
    if (!notification.isRead) {
      setAdminNotifications((items) =>
        items.map((item) =>
          item._id === notification._id ? { ...item, isRead: true } : item,
        ),
      );
      try {
        await discussionApi.markNotificationAsRead(notification._id);
      } catch {
        // The unread state will be restored on the next notification refresh.
      }
    }
    setIsNotificationMenuOpen(false);
    navigate(
      notification.type === 'COURSE_APPROVAL_REQUESTED'
        ? '/admin/courses'
        : notification.type === 'COURSE_COMPLETED'
          ? '/admin/statistics'
          : '/admin/refunds',
    );
  };

  if (isLoading) {
    return (
      <div className="admin-guard-container">
        <div className="admin-guard-spinner" />
        <p>Đang kiểm tra quyền truy cập Quản trị viên...</p>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="admin-guard-container">
        <div className="admin-guard-card">
          <div className="admin-guard-icon unauth">
            <IconlyShield size={36} color="#111111" />
          </div>
          <h2>Yêu cầu đăng nhập Quản trị viên</h2>
          <p>
            Khu vực Quản trị (Admin) yêu cầu đăng nhập bằng tài khoản Quản trị
            viên hệ thống để truy cập.
          </p>
          <button
            type="button"
            className="btn-guard-primary"
            onClick={() => navigate('/login')}
          >
            Đăng nhập tài khoản Admin
          </button>
        </div>
      </div>
    );
  }

  if (user.role !== 'ADMIN') {
    return (
      <div className="admin-guard-container">
        <div className="admin-guard-card">
          <div className="admin-guard-icon forbidden">
            <IconlyShield size={36} color="#dc2626" />
          </div>
          <h2>Từ chối truy cập (403 Forbidden)</h2>
          <p>
            Bạn không có quyền truy cập vào Khu vực Quản trị viên. Trang này chỉ
            dành riêng cho tài khoản Quản trị viên (Admin) của hệ thống.
          </p>
          <div className="admin-guard-actions">
            <button
              type="button"
              className="btn-guard-primary"
              onClick={() => navigate('/')}
            >
              Về Trang chủ
            </button>
            {user.role === 'INSTRUCTOR' && (
              <button
                type="button"
                className="btn-guard-secondary"
                onClick={() => navigate('/instructor/courses')}
              >
                Vào Bảng điều khiển Giảng viên
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`admin-layout-root ${isSidebarCollapsed ? 'admin-layout-collapsed' : ''}`}
    >
      {/* Sidebar */}
      <aside className="admin-sidebar">
        <div className="admin-sidebar-header">
          <div
            className="admin-brand"
            onClick={() => navigate('/admin/categories')}
            role="button"
            tabIndex={0}
          >
            <img
              src="/logo.svg"
              alt="Purrfect"
              className="admin-brand-logo-img"
            />
            <span className="admin-brand-badge">ADMIN</span>
          </div>
        </div>
        <button
          type="button"
          className="admin-sidebar-toggle"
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

        <nav className="admin-sidebar-nav">
          <div className="admin-nav-section-label">Quản trị nội dung</div>

          <button
            type="button"
            className={`admin-nav-item ${activeTab === 'course-approvals' ? 'active' : ''}`}
            title="Phê duyệt khóa học"
            onClick={() => navigate('/admin/courses')}
          >
            <div className="admin-nav-icon">
              <IconlyTick size={18} color="currentColor" />
            </div>
            <span>Phê duyệt khóa học</span>
          </button>

          <button
            type="button"
            className={`admin-nav-item ${activeTab === 'moderation' ? 'active' : ''}`}
            title="Kiểm duyệt nội dung"
            onClick={() => navigate('/admin/moderation')}
          >
            <div className="admin-nav-icon">
              <IconlyShield size={18} color="currentColor" />
            </div>
            <span>Kiểm duyệt nội dung</span>
          </button>

          <button
            type="button"
            className={`admin-nav-item ${activeTab === 'categories' ? 'active' : ''}`}
            title="Quản lý danh mục"
            onClick={() => navigate('/admin/categories')}
          >
            <div className="admin-nav-icon">
              <IconlyCategory size={18} color="currentColor" />
            </div>
            <span>Quản lý danh mục</span>
          </button>

          <button
            type="button"
            className={`admin-nav-item ${activeTab === 'coupons' ? 'active' : ''}`}
            title="Mã giảm giá"
            onClick={() => navigate('/admin/coupons')}
          >
            <div className="admin-nav-icon">
              <IconlyDiscount size={18} color="currentColor" />
            </div>
            <span>Mã giảm giá</span>
          </button>

          <div className="admin-nav-section-label">Vận hành & Hệ thống</div>

          <button
            type="button"
            className={`admin-nav-item ${activeTab === 'statistics' ? 'active' : ''}`}
            title="Thống kê"
            onClick={() => navigate('/admin/statistics')}
          >
            <div className="admin-nav-icon">
              <IconlyGraph size={18} color="currentColor" />
            </div>
            <span>Thống kê</span>
          </button>

          <button
            type="button"
            className={`admin-nav-item ${activeTab === 'instructor-applications' ? 'active' : ''}`}
            title="Duyệt đơn giảng viên"
            onClick={() => navigate('/admin/instructor-applications')}
          >
            <div className="admin-nav-icon">
              <IconlyWork size={18} color="currentColor" />
            </div>
            <span>Duyệt đơn giảng viên</span>
          </button>

          <button
            type="button"
            className={`admin-nav-item ${activeTab === 'system-configs' ? 'active' : ''}`}
            title="Cấu hình hệ thống"
            onClick={() => navigate('/admin/system-configs')}
          >
            <div className="admin-nav-icon">
              <IconlySetting size={18} color="currentColor" />
            </div>
            <span>Cấu hình hệ thống</span>
          </button>

          <button
            type="button"
            className={`admin-nav-item ${activeTab === 'users' ? 'active' : ''}`}
            title="Quản lý người dùng"
            onClick={() => navigate('/admin/users')}
          >
            <div className="admin-nav-icon">
              <IconlyUserGroup size={18} color="currentColor" />
            </div>
            <span>Quản lý người dùng</span>
          </button>

          <button
            type="button"
            className={`admin-nav-item ${activeTab === 'refunds' ? 'active' : ''}`}
            title="Hoàn tiền & Rút tiền"
            onClick={() => navigate('/admin/refunds')}
          >
            <div className="admin-nav-icon">
              <IconlyDiscount size={18} color="currentColor" />
            </div>
            <span>Hoàn tiền & Rút tiền</span>
          </button>

          <button
            type="button"
            className={`admin-nav-item ${activeTab === 'messages' ? 'active' : ''}`}
            title="Tin nhắn hỗ trợ"
            onClick={() => navigate('/admin/messages')}
          >
            <div className="admin-nav-icon">
              <IconlyChat size={18} color="currentColor" />
            </div>
            <span style={{ flex: 1, textAlign: 'left' }}>Tin nhắn hỗ trợ</span>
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
        </nav>

        <div className="admin-sidebar-footer">
          <div className="admin-user-info">
            <img
              src={
                user?.avatarUrl ||
                `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(user?.email || 'admin@purrfect.com')}`
              }
              alt="Admin Avatar"
              className="admin-user-avatar"
            />
            <div className="admin-user-meta">
              <span className="admin-user-name">
                {user?.fullName || user?.email || 'Quản trị viên'}
              </span>
              <span className="admin-user-role">ADMINISTRATOR</span>
            </div>
          </div>
          <button
            type="button"
            className="admin-btn-logout"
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
          className="admin-sidebar-backdrop"
          aria-label="Đóng menu quản trị"
          onClick={() => setIsSidebarCollapsed(true)}
        />
      )}

      {/* Main Area */}
      <div className="admin-main-container">
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            <button
              type="button"
              className="admin-mobile-nav-toggle"
              aria-label={
                isSidebarCollapsed ? 'Mở menu quản trị' : 'Đóng menu quản trị'
              }
              aria-expanded={!isSidebarCollapsed}
              onClick={() => setIsSidebarCollapsed((collapsed) => !collapsed)}
            >
              <span aria-hidden="true">☰</span>
            </button>
            <div className="admin-breadcrumbs">
              <span>Admin</span>
              <span>/</span>
              <span className="admin-breadcrumb-active">{pageTitle}</span>
            </div>
          </div>

          <div className="admin-topbar-right">
            <div className="admin-notification-wrap">
              <button
                type="button"
                className="admin-notification-button"
                aria-label={`Thông báo${unreadAdminNotifications ? `, ${unreadAdminNotifications} chưa đọc` : ''}`}
                aria-expanded={isNotificationMenuOpen}
                onClick={() => setIsNotificationMenuOpen((isOpen) => !isOpen)}
              >
                <IconlyBell size={19} color="currentColor" />
                {unreadAdminNotifications > 0 && (
                  <span className="admin-notification-badge">
                    {unreadAdminNotifications > 99
                      ? '99+'
                      : unreadAdminNotifications}
                  </span>
                )}
              </button>
              {isNotificationMenuOpen && (
                <div className="admin-notification-dropdown">
                  <div className="admin-notification-heading">
                    <strong>Thông báo</strong>
                    <span>{unreadAdminNotifications} chưa đọc</span>
                  </div>
                  {adminNotifications.length === 0 ? (
                    <p>Chưa có thông báo mới.</p>
                  ) : (
                    <div className="admin-notification-list">
                      {adminNotifications.slice(0, 10).map((notification) => (
                        <button
                          key={notification._id}
                          type="button"
                          className={notification.isRead ? '' : 'unread'}
                          onClick={() =>
                            void handleAdminNotificationClick(notification)
                          }
                        >
                          <strong>{notification.title}</strong>
                          <span>{notification.message}</span>
                          <small>
                            {new Date(notification.createdAt).toLocaleString(
                              'vi-VN',
                              { dateStyle: 'short', timeStyle: 'short' },
                            )}
                          </small>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              className="admin-btn-return-home"
              onClick={() => navigate('/')}
            >
              <IconlyHome size={16} color="currentColor" />
              <span>Về trang chủ</span>
            </button>
          </div>
        </header>

        <main className="admin-content-body">{children}</main>
      </div>
    </div>
  );
};
