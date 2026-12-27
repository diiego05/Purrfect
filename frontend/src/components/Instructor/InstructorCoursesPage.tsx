import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import type {
  InstructorCourse,
  InstructorStats,
} from '../../types/instructorCourse';
import type { Category } from '../../types/course';
import {
  fetchInstructorCourses,
  submitCourseForApproval,
  toggleCourseStatus,
  approveInstructorCourse,
  rejectInstructorCourse,
} from '../../services/instructorCourseApi';
import { fetchCategories } from '../../services/courseApi';
import { CourseEditorView } from './CourseEditorView';
import { CourseStudentsModal } from './CourseStudentsModal';
import {
  IconlyFolder,
  IconlyPlus,
  IconlyTick,
  IconlyEdit,
  IconlySearch,
  IconlyStar,
  IconlyUserGroup,
  IconlyAward,
  IconlyDiscovery,
  IconlyBookmark,
  IconlyClose,
} from '../Onboarding/IconlyIcons';
import { formatVND } from '../../utils/format';
import './InstructorCoursesPage.css';

export const InstructorCoursesPage: React.FC<{ isCreatingNew: boolean }> = ({
  isCreatingNew,
}) => {
  const { user, isAuthenticated, navigate } = useAuth();

  // Dữ liệu
  const [courses, setCourses] = useState<InstructorCourse[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [stats, setStats] = useState<InstructorStats>({
    total: 0,
    published: 0,
    pendingApproval: 0,
    draft: 0,
    rejected: 0,
    disabled: 0,
    totalStudents: 0,
    totalRevenue: 0,
  });

  // Bộ lọc & Phân trang
  const [activeStatusTab, setActiveStatusTab] = useState<string>('ALL');
  const [searchKeyword, setSearchKeyword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [toastMsg, setToastMsg] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const pageSize = 8;

  useEffect(() => {
    setPage(1);
  }, [activeStatusTab, searchKeyword]);

  // Chế độ Soạn thảo / Tạo mới khóa học (Hiển thị dạng trang View, không Popup)
  const [editingCourse, setEditingCourse] = useState<InstructorCourse | null>(
    null,
  );

  // Modal xem danh sách học viên của khóa học
  const [viewingStudentsCourse, setViewingStudentsCourse] =
    useState<InstructorCourse | null>(null);

  // Tải danh mục ngành học
  useEffect(() => {
    fetchCategories()
      .then((cats) => setCategories(cats))
      .catch((err) => console.error('Lỗi khi tải danh mục:', err));
  }, []);

  // Tải danh sách khóa học của giảng viên
  // Tải danh sách khóa học của giảng viên khi mount hoặc khi bộ lọc thay đổi
  useEffect(() => {
    if (!isAuthenticated) return;
    let isMounted = true;
    fetchInstructorCourses({
      status: activeStatusTab,
      search: searchKeyword,
    })
      .then((res) => {
        if (!isMounted) return;
        setCourses(res.data.courses || []);
        setStats(res.data.stats);
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Lỗi khi tải danh sách khóa học giảng viên',
        );
        setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isAuthenticated, activeStatusTab, searchKeyword]);

  // Hàm reload khi hoàn thành thao tác
  const reloadCourses = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await fetchInstructorCourses({
        status: activeStatusTab,
        search: searchKeyword,
      });
      setCourses(res.data.courses || []);
      setStats(res.data.stats);
    } catch {
      // Bỏ qua lỗi ngầm khi reload
    }
  }, [isAuthenticated, activeStatusTab, searchKeyword]);

  // Tự tắt Toast
  useEffect(() => {
    if (!toastMsg) return;
    const timer = setTimeout(() => setToastMsg(''), 4000);
    return () => clearTimeout(timer);
  }, [toastMsg]);

  // Gửi phê duyệt trực tiếp từ danh sách
  const handleSubmitApprovalDirect = async (courseId: string) => {
    try {
      const res = await submitCourseForApproval(courseId);
      setToastMsg(res.message);
      reloadCourses();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể gửi duyệt');
    }
  };

  // Chuyển đổi trạng thái Ngừng kinh doanh / Mở bán lại
  const handleToggleStatus = async (courseId: string) => {
    try {
      const res = await toggleCourseStatus(courseId);
      setToastMsg(res.message);
      reloadCourses();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Lỗi khi đổi trạng thái',
      );
    }
  };

  // Quản trị viên duyệt xuất bản khóa học
  const handleApproveCourse = async (courseId: string) => {
    try {
      const res = await approveInstructorCourse(courseId);
      setToastMsg(res.message);
      reloadCourses();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Lỗi khi phê duyệt khóa học',
      );
    }
  };

  // Quản trị viên từ chối phê duyệt khóa học
  const handleRejectCourse = async (courseId: string) => {
    const reason = window.prompt(
      'Nhập lý do từ chối khóa học (tùy chọn):',
      'Nội dung khóa học chưa đạt chuẩn kiểm duyệt.',
    );
    if (reason === null) return;
    try {
      const res = await rejectInstructorCourse(courseId, reason);
      setToastMsg(res.message);
      reloadCourses();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Lỗi khi từ chối khóa học',
      );
    }
  };

  // Nếu người dùng chưa đăng nhập
  if (!isAuthenticated) {
    return (
      <div className="instructor-page">
        <div className="instructor-container">
          <div
            className="instructor-stat-card"
            style={{
              textAlign: 'center',
              padding: '60px 20px',
              maxWidth: '480px',
              margin: '40px auto',
            }}
          >
            <IconlyFolder size={48} color="#111111" />
            <h3
              style={{
                fontSize: '20px',
                fontWeight: 800,
                margin: '16px 0 8px',
                color: '#0f172a',
              }}
            >
              Yêu cầu đăng nhập Giảng viên
            </h3>
            <p
              style={{
                color: '#64748b',
                fontSize: '14px',
                marginBottom: '20px',
              }}
            >
              Vui lòng đăng nhập với tài khoản có vai trò{' '}
              <strong>Giảng viên (Instructor)</strong> để sử dụng bảng quản lý
              khóa học.
            </p>
            <button
              type="button"
              className="btn-create-course"
              style={{ margin: '0 auto' }}
              onClick={() => navigate('/login')}
            >
              Đăng nhập ngay
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Nếu vai trò không phải INSTRUCTOR hoặc ADMIN
  if (user && user.role !== 'INSTRUCTOR' && user.role !== 'ADMIN') {
    return (
      <div className="instructor-page">
        <div className="instructor-container">
          <div
            className="instructor-stat-card"
            style={{
              textAlign: 'center',
              padding: '60px 20px',
              maxWidth: '540px',
              margin: '40px auto',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'center',
                marginBottom: '12px',
              }}
            >
              <IconlyAward size={44} color="#34d399" />
            </div>
            <h3
              style={{
                fontSize: '20px',
                fontWeight: 800,
                margin: '0 0 10px',
                color: '#0f172a',
              }}
            >
              Khu vực dành cho Giảng viên (Instructor)
            </h3>
            <p
              style={{
                color: '#64748b',
                fontSize: '14px',
                lineHeight: 1.6,
                marginBottom: '20px',
              }}
            >
              Tài khoản hiện tại của bạn có vai trò{' '}
              <strong>Học viên ({user.role})</strong>. Tính năng quản lý khóa
              học, tổ chức chương học và tải video/tài liệu chỉ dành cho tài
              khoản có vai trò <strong>Giảng viên</strong>.
            </p>
            <div
              style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}
            >
              <button
                type="button"
                className="btn-action-secondary"
                onClick={() => navigate('/')}
              >
                Về trang chủ
              </button>
              <button
                type="button"
                className="btn-create-course"
                onClick={() => navigate('/profile')}
              >
                Cập nhật hồ sơ
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Nếu người dùng đang trong chế độ Tạo mới hoặc Soạn thảo khóa học -> Hiển thị dạng trang View (Không popup)
  if (isCreatingNew || editingCourse) {
    const closeEditor = () => {
      if (isCreatingNew) navigate('/instructor/courses');
      setEditingCourse(null);
      reloadCourses();
    };
    return (
      <CourseEditorView
        course={editingCourse}
        categories={categories}
        onClose={closeEditor}
        onSuccess={(updated, msg) => {
          setCourses((previous) =>
            previous.map((course) =>
              course._id === updated._id
                ? {
                    ...course,
                    price: updated.price,
                    discountPrice: updated.discountPrice,
                  }
                : course,
            ),
          );
          setToastMsg(msg);
          closeEditor();
        }}
      />
    );
  }

  return (
    <div className="instructor-page">
      <div className="instructor-container">
        {/* =========================================================================
            1. HEADER KHU VỰC GIẢNG VIÊN
           ========================================================================= */}
        <div className="instructor-header">
          <div className="instructor-header-left">
            <h1 className="instructor-title">Quản lý khóa học giảng dạy</h1>
          </div>

          <button
            type="button"
            className="btn-create-course"
            onClick={() => navigate('/instructor/courses/new')}
          >
            <IconlyPlus size={18} color="#ffffff" />
            <span>Tạo khóa học mới</span>
          </button>
        </div>

        {/* Thông báo lỗi nếu có */}
        {errorMsg && (
          <div
            className="playlist-alert playlist-alert-error"
            style={{ marginBottom: '20px' }}
          >
            <span>{errorMsg}</span>
          </div>
        )}

        {/* =========================================================================
            2. CHỈ SỐ KPI GIẢNG VIÊN (STATS GRID)
           ========================================================================= */}
        <div className="instructor-stats-grid">
          <div className="instructor-stat-card">
            <span className="stat-label">Tổng khóa học</span>
            <span className="stat-value">{stats.total}</span>
            <span className="stat-sub">Tất cả trạng thái</span>
          </div>

          <div className="instructor-stat-card stat-card-published">
            <span className="stat-label">Đang phát hành</span>
            <span className="stat-value">{stats.published}</span>
            <span className="stat-sub">Học viên đang học</span>
          </div>

          <div className="instructor-stat-card stat-card-pending">
            <span className="stat-label">Chờ phê duyệt</span>
            <span className="stat-value">{stats.pendingApproval}</span>
            <span className="stat-sub">Đang chờ Admin duyệt</span>
          </div>

          <div className="instructor-stat-card stat-card-draft">
            <span className="stat-label">Bản nháp (Draft)</span>
            <span className="stat-value">{stats.draft}</span>
            <span className="stat-sub">Đang soạn thảo</span>
          </div>
        </div>

        {/* =========================================================================
            3. THANH CÔNG CỤ & BỘ LỌC TRẠNG THÁI
           ========================================================================= */}
        <div className="instructor-toolbar">
          <div className="instructor-filter-tabs">
            {[
              { id: 'ALL', label: 'Tất cả' },
              { id: 'PUBLISHED', label: 'Đang phát hành' },
              { id: 'PENDING_APPROVAL', label: 'Chờ duyệt' },
              { id: 'DRAFT', label: 'Bản nháp' },
              { id: 'REJECTED', label: 'Bị từ chối' },
              { id: 'DISABLED', label: 'Ngừng kinh doanh' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`filter-tab-btn ${activeStatusTab === tab.id ? 'active' : ''}`}
                onClick={() => setActiveStatusTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="instructor-search-box">
            <IconlySearch size={16} color="#64748b" />
            <input
              type="text"
              placeholder="Tìm kiếm theo tiêu đề..."
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
            />
          </div>
        </div>

        {/* =========================================================================
            4. DANH SÁCH KHÓA HỌC
           ========================================================================= */}
        {loading ? (
          <div
            style={{ textAlign: 'center', padding: '60px 0', color: '#64748b' }}
          >
            <div
              className="playlist-spinner"
              style={{ margin: '0 auto 12px' }}
            />
            <p>Đang tải danh sách khóa học giảng viên...</p>
          </div>
        ) : courses.length === 0 ? (
          <div
            className="instructor-stat-card"
            style={{ textAlign: 'center', padding: '60px 20px' }}
          >
            <IconlyFolder size={44} color="#94a3b8" />
            <h3
              style={{
                fontSize: '18px',
                fontWeight: 700,
                margin: '14px 0 6px',
                color: '#0f172a',
              }}
            >
              Chưa có khóa học nào phù hợp
            </h3>
            <p
              style={{
                color: '#64748b',
                fontSize: '14px',
                marginBottom: '16px',
              }}
            >
              Bắt đầu tạo bài giảng đầu tiên của bạn để chia sẻ kiến thức tới
              hàng ngàn học viên.
            </p>
            <button
              type="button"
              className="btn-create-course"
              style={{ margin: '0 auto' }}
              onClick={() => navigate('/instructor/courses/new')}
            >
              <IconlyPlus size={16} color="#ffffff" />
              <span>Tạo khóa học ngay</span>
            </button>
          </div>
        ) : (
          <>
            <div className="instructor-courses-grid">
              {courses
                .slice((page - 1) * pageSize, page * pageSize)
                .map((c) => {
                  const salePrice =
                    c.discountPrice &&
                    c.discountPrice > 0 &&
                    c.discountPrice < c.price
                      ? c.discountPrice
                      : null;
                  const categoryName =
                    typeof c.categoryId === 'object' && c.categoryId?.name
                      ? c.categoryId.name
                      : 'Chưa phân loại';

                  const totalLectures = (c.sections || []).reduce(
                    (acc, sec) => acc + (sec.lectures?.length || 0),
                    0,
                  );

                  return (
                    <div key={c._id} className="instructor-course-row">
                      {/* Thumbnail & Badge */}
                      <div className="instructor-course-thumb">
                        <img src={c.thumbnailUrl} alt={c.title} />
                        <span
                          className={`course-status-badge ${
                            c.status === 'PUBLISHED'
                              ? 'badge-published'
                              : c.status === 'PENDING_APPROVAL'
                                ? 'badge-pending'
                                : c.status === 'REJECTED'
                                  ? 'badge-rejected'
                                  : c.status === 'DISABLED'
                                    ? 'badge-disabled'
                                    : 'badge-draft'
                          }`}
                        >
                          {c.status === 'PUBLISHED'
                            ? 'Đang phát hành'
                            : c.status === 'PENDING_APPROVAL'
                              ? 'Chờ duyệt'
                              : c.status === 'REJECTED'
                                ? 'Từ chối'
                                : c.status === 'DISABLED'
                                  ? 'Ngừng bán'
                                  : 'Bản nháp'}
                        </span>
                      </div>

                      {/* Thông tin khóa học */}
                      <div className="instructor-course-info">
                        <h3
                          className="instructor-course-title"
                          onClick={() => setEditingCourse(c)}
                          title="Nhấn để mở trình soạn thảo"
                        >
                          {c.title}
                        </h3>

                        <div className="instructor-course-meta">
                          <span>
                            <IconlyFolder size={14} color="#94a3b8" />
                            <span>{categoryName}</span>
                          </span>
                          <span>
                            <IconlyDiscovery size={14} color="#38bdf8" />
                            <span>Trình độ: {c.level}</span>
                          </span>
                          <span>
                            <IconlyBookmark size={14} color="#34d399" />
                            <span>
                              <strong>{(c.sections || []).length}</strong>{' '}
                              chương • <strong>{totalLectures}</strong> bài
                              giảng
                            </span>
                          </span>
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewingStudentsCourse(c);
                            }}
                            style={{
                              cursor: 'pointer',
                              color: '#111111',
                              fontWeight: 600,
                              padding: '2px 6px',
                              background: '#eff6ff',
                              borderRadius: '4px',
                            }}
                            title="Xem danh sách học viên ghi danh khóa học này"
                          >
                            <IconlyUserGroup size={14} color="#111111" />
                            <span>
                              {(c.totalStudents || 0).toLocaleString('vi-VN')}{' '}
                              học viên
                            </span>
                          </span>
                          <span>
                            <IconlyStar size={14} color="#f59e0b" />
                            <span>
                              {c.averageRating
                                ? c.averageRating.toFixed(1)
                                : '—'}
                            </span>
                          </span>
                        </div>

                        <div className="instructor-course-pricing">
                          <span>{formatVND(salePrice ?? c.price)}</span>
                          {salePrice !== null && (
                            <span className="original">
                              {formatVND(c.price)}
                            </span>
                          )}
                          {c.badge && (
                            <span
                              style={{
                                fontSize: '11px',
                                background: '#fef2f2',
                                color: '#dc2626',
                                padding: '2px 6px',
                                borderRadius: '4px',
                              }}
                            >
                              {c.badge}
                            </span>
                          )}
                        </div>

                        {/* Lý do từ chối nếu có */}
                        {c.status === 'REJECTED' && c.rejectionReason && (
                          <div
                            style={{
                              marginTop: '8px',
                              background: '#fef2f2',
                              color: '#b91c1c',
                              padding: '6px 10px',
                              borderRadius: '6px',
                              fontSize: '12.5px',
                            }}
                          >
                            <strong>Lý do từ chối:</strong> {c.rejectionReason}
                          </div>
                        )}
                      </div>

                      {/* Nhóm nút hành động */}
                      <div className="instructor-course-actions">
                        <button
                          type="button"
                          className="btn-action-edit"
                          onClick={() => setEditingCourse(c)}
                        >
                          <IconlyEdit size={15} color="#ffffff" />
                          <span>Soạn thảo</span>
                        </button>

                        {/* Nút gửi phê duyệt nếu đang là DRAFT hoặc REJECTED */}
                        {(c.status === 'DRAFT' || c.status === 'REJECTED') && (
                          <button
                            type="button"
                            className="btn-action-submit"
                            onClick={() => handleSubmitApprovalDirect(c._id)}
                          >
                            <span>Gửi duyệt</span>
                          </button>
                        )}

                        {/* Admin: Phê duyệt hoặc từ chối khóa học đang chờ duyệt */}
                        {user?.role === 'ADMIN' &&
                          c.status === 'PENDING_APPROVAL' && (
                            <>
                              <button
                                type="button"
                                className="btn-action-submit"
                                style={{
                                  background:
                                    'linear-gradient(135deg, #059669 0%, #10b981 100%)',
                                  boxShadow:
                                    '0 2px 10px rgba(16, 185, 129, 0.35)',
                                }}
                                onClick={() => handleApproveCourse(c._id)}
                                title="Phê duyệt xuất bản khóa học"
                              >
                                <IconlyTick size={14} color="#ffffff" />
                                <span>Duyệt</span>
                              </button>
                              <button
                                type="button"
                                className="btn-action-danger"
                                style={{
                                  padding: '6px 12px',
                                  fontSize: '13px',
                                }}
                                onClick={() => handleRejectCourse(c._id)}
                                title="Từ chối phê duyệt"
                              >
                                <IconlyClose size={14} color="#f87171" />
                                <span>Từ chối</span>
                              </button>
                            </>
                          )}

                        {/* Xem danh sách học viên ghi danh của khóa học này */}
                        <button
                          type="button"
                          className="btn-action-secondary"
                          style={{
                            color: '#111111',
                            borderColor: '#bfdbfe',
                            background: '#eff6ff',
                          }}
                          onClick={() => setViewingStudentsCourse(c)}
                          title="Xem danh sách học viên ghi danh khóa học này"
                        >
                          <IconlyUserGroup size={14} color="#111111" />
                          <span>
                            Học viên (
                            {(c.totalStudents || 0).toLocaleString('vi-VN')})
                          </span>
                        </button>

                        {/* Tạm dừng kinh doanh / Mở bán lại */}
                        {(c.status === 'PUBLISHED' ||
                          c.status === 'DISABLED') && (
                          <button
                            type="button"
                            className="btn-action-secondary"
                            onClick={() => handleToggleStatus(c._id)}
                            title={
                              c.status === 'PUBLISHED'
                                ? 'Ngừng bán khóa học'
                                : 'Mở bán lại khóa học'
                            }
                          >
                            <span>
                              {c.status === 'PUBLISHED'
                                ? 'Tạm ngừng bán'
                                : 'Mở bán lại'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>

            {/* Phân trang danh sách khóa học */}
            {courses.length > pageSize && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '16px 8px 8px',
                  marginTop: '12px',
                  fontSize: '0.85rem',
                  color: '#64748b',
                  flexWrap: 'wrap',
                  gap: '10px',
                }}
              >
                <span>
                  Hiển thị {(page - 1) * pageSize + 1} -{' '}
                  {Math.min(page * pageSize, courses.length)} trong tổng số{' '}
                  <strong>{courses.length}</strong> khóa học
                </span>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    style={{
                      padding: '6px 14px',
                      border: '1px solid #e2e8f0',
                      borderRadius: '6px',
                      background: page <= 1 ? '#f8fafc' : '#ffffff',
                      color: page <= 1 ? '#94a3b8' : '#334155',
                      cursor: page <= 1 ? 'not-allowed' : 'pointer',
                      fontWeight: 500,
                    }}
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Trước
                  </button>
                  {Array.from(
                    { length: Math.ceil(courses.length / pageSize) },
                    (_, i) => i + 1,
                  ).map((p) => (
                    <button
                      key={p}
                      type="button"
                      style={{
                        padding: '6px 12px',
                        border: p === page ? 'none' : '1px solid #e2e8f0',
                        borderRadius: '6px',
                        background: p === page ? '#111111' : '#ffffff',
                        color: p === page ? '#ffffff' : '#334155',
                        fontWeight: p === page ? 600 : 500,
                        cursor: 'pointer',
                      }}
                      onClick={() => setPage(p)}
                    >
                      {p}
                    </button>
                  ))}
                  <button
                    type="button"
                    style={{
                      padding: '6px 14px',
                      border: '1px solid #e2e8f0',
                      borderRadius: '6px',
                      background:
                        page >= Math.ceil(courses.length / pageSize)
                          ? '#f8fafc'
                          : '#ffffff',
                      color:
                        page >= Math.ceil(courses.length / pageSize)
                          ? '#94a3b8'
                          : '#334155',
                      cursor:
                        page >= Math.ceil(courses.length / pageSize)
                          ? 'not-allowed'
                          : 'pointer',
                      fontWeight: 500,
                    }}
                    disabled={page >= Math.ceil(courses.length / pageSize)}
                    onClick={() =>
                      setPage((p) =>
                        Math.min(Math.ceil(courses.length / pageSize), p + 1),
                      )
                    }
                  >
                    Sau
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Modal xem danh sách học viên của khóa học */}
      {viewingStudentsCourse && (
        <CourseStudentsModal
          course={viewingStudentsCourse}
          onClose={() => setViewingStudentsCourse(null)}
          onNavigateFull={() => {
            const cId = viewingStudentsCourse._id;
            setViewingStudentsCourse(null);
            navigate(`/instructor/students?courseId=${cId}`);
          }}
          onStudentsChanged={() => reloadCourses()}
        />
      )}

      {/* Toast Feedback */}
      {toastMsg && (
        <div className="playlist-toast">
          <IconlyTick size={18} color="#22c55e" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
};
