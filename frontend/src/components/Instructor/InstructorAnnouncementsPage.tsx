import { useEffect, useState, type FC, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  fetchInstructorCourses,
  sendCourseAnnouncement,
} from '../../services/instructorCourseApi';
import type { InstructorCourse } from '../../types/instructorCourse';
import { IconlyInfoCircle, IconlySend } from '../Onboarding/IconlyIcons';
import './InstructorAnnouncementsPage.css';

export const InstructorAnnouncementsPage: FC = () => {
  const { user } = useAuth();
  const [courses, setCourses] = useState<InstructorCourse[]>([]);
  const [courseId, setCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let isMounted = true;
    const loadCourses = async () => {
      setLoadingCourses(true);
      try {
        const res = await fetchInstructorCourses(
          user?.role === 'ADMIN' ? { all: true, adminView: true } : undefined,
        );
        if (!isMounted) return;
        const publishedCourses = (res.data?.courses || []).filter(
          (course) => course.status === 'PUBLISHED',
        );
        setCourses(publishedCourses);
        setCourseId((current) => current || publishedCourses[0]?._id || '');
      } catch (err) {
        if (isMounted) {
          setError(
            err instanceof Error
              ? err.message
              : 'Không thể tải danh sách khóa học.',
          );
        }
      } finally {
        if (isMounted) setLoadingCourses(false);
      }
    };

    void loadCourses();
    return () => {
      isMounted = false;
    };
  }, [user?.role]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setSuccess('');

    if (!courseId) {
      setError('Vui lòng chọn khóa học cần gửi thông báo.');
      return;
    }
    if (!title.trim() || !message.trim()) {
      setError('Vui lòng nhập tiêu đề và nội dung thông báo.');
      return;
    }

    setSending(true);
    try {
      const result = await sendCourseAnnouncement({
        courseId,
        title: title.trim(),
        message: message.trim(),
      });
      setSuccess(result.message);
      setTitle('');
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể gửi thông báo.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="instructor-announcements-page">
      <div className="announcements-page-heading">
        <div>
          <h1>Thông báo khóa học</h1>
        </div>
      </div>

      <section className="announcement-card">
        <form className="announcement-form" onSubmit={handleSubmit}>
          <label className="announcement-field">
            <span>Khóa học nhận thông báo</span>
            <select
              value={courseId}
              onChange={(event) => setCourseId(event.target.value)}
              disabled={loadingCourses || courses.length === 0 || sending}
              required
            >
              {loadingCourses ? (
                <option value="">Đang tải khóa học...</option>
              ) : courses.length === 0 ? (
                <option value="">Chưa có khóa học đã xuất bản</option>
              ) : (
                courses.map((course) => (
                  <option key={course._id} value={course._id}>
                    {course.title}
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="announcement-field">
            <span>Tiêu đề</span>
            <input
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={120}
              placeholder="Ví dụ: Lịch học tuần này đã được cập nhật"
              disabled={sending}
              required
            />
            <small>{title.length}/120</small>
          </label>

          <label className="announcement-field">
            <span>Nội dung thông báo</span>
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={3000}
              rows={7}
              placeholder="Nhập nội dung bạn muốn gửi đến học viên..."
              disabled={sending}
              required
            />
            <small>{message.length}/3000</small>
          </label>

          <div className="announcement-recipient-note">
            <IconlyInfoCircle size={18} color="#3a606e" />
            <span>
              Thông báo sẽ được gửi đến học viên đang có quyền học khóa học đã
              chọn.
            </span>
          </div>

          {error && (
            <div className="announcement-feedback error" role="alert">
              {error}
            </div>
          )}
          {success && (
            <div className="announcement-feedback success" role="status">
              {success}
            </div>
          )}

          <div className="announcement-form-actions">
            <button
              type="submit"
              className="announcement-send-btn"
              disabled={sending || loadingCourses || courses.length === 0}
            >
              <IconlySend size={17} color="#ffffff" />
              <span>{sending ? 'Đang gửi...' : 'Gửi thông báo'}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};
