import React, { useState, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';

import { authApi } from '../../services/authApi';
import {
  IconlyUserGroup,
  IconlyImage,
  IconlyShield,
  IconlyTick,
  IconlyClose,
  IconlyEdit,
  IconlyTimeCircle,
} from '../Onboarding/IconlyIcons';
import './ProfilePage.css';

type Message = { vi: string; en: string };

interface FormState {
  fullName: string;
  phoneNumber: string;
  bio: string;
  avatarUrl: string;
}

export const ProfilePage: React.FC = () => {
  const { user, isAuthenticated, isLoading, updateUser, navigate } = useAuth();
  const { language } = useLanguage();
  const en = language === 'en';

  const [form, setForm] = useState<FormState>(() => ({
    fullName: user?.fullName || '',
    phoneNumber: user?.phoneNumber || '',
    bio: user?.bio || '',
    avatarUrl: user?.avatarUrl || '',
  }));

  const [previewAvatar, setPreviewAvatar] = useState<string>(
    () => user?.avatarUrl || '',
  );
  const [prevUserId, setPrevUserId] = useState<string | undefined>(user?.id);

  // Cập nhật form state khi đối tượng user khởi tạo hoặc thay đổi (chuẩn React)
  if (user && user.id !== prevUserId) {
    setPrevUserId(user.id);
    setForm({
      fullName: user.fullName || '',
      phoneNumber: user.phoneNumber || '',
      bio: user.bio || '',
      avatarUrl: user.avatarUrl || '',
    });
    setPreviewAvatar(user.avatarUrl || '');
  }

  const [avatarUploading, setAvatarUploading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Thông báo phản hồi giao diện
  const [successMessage, setSuccessMessage] = useState<Message | null>(null);
  const [errorMessage, setErrorMessage] = useState<Message | null>(null);
  const [avatarError, setAvatarError] = useState<Message | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleAvatarFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setAvatarError(null);
    setErrorMessage(null);
    setSuccessMessage(null);

    // Danh sách định dạng ảnh hợp lệ (jpg, png, webp)
    const validExtensions = ['jpg', 'jpeg', 'png', 'webp'];
    const validMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
    const fileExtension = file.name.split('.').pop()?.toLowerCase() || '';

    // 4a. Kiểm tra sai định dạng tệp tin
    const isValidFormat =
      validMimeTypes.includes(file.type) ||
      validExtensions.includes(fileExtension);

    if (!isValidFormat) {
      setAvatarError({
        vi: 'Tệp tin ảnh đại diện không hợp lệ (sai định dạng .jpg, .png, .webp). Hệ thống từ chối tải ảnh và giữ nguyên ảnh cũ trên tài khoản.',
        en: 'Please select a JPG, PNG or WebP image. Your current photo was kept.',
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // 4a. Kiểm tra dung lượng tệp tin vượt quá 5MB
    const MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
    if (file.size > MAX_SIZE_BYTES) {
      const actualSizeMB = (file.size / (1024 * 1024)).toFixed(2);
      setAvatarError({
        vi: `Tệp tin ảnh đại diện không hợp lệ (vượt quá dung lượng > 5MB: ${actualSizeMB}MB). Hệ thống từ chối tải ảnh và giữ nguyên ảnh cũ trên tài khoản.`,
        en: `This photo is larger than 5 MB (${actualSizeMB} MB). Your current photo was kept.`,
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // Tệp hợp lệ: Hiển thị preview tức thời và tiến hành upload
    const localUrl = URL.createObjectURL(file);
    setPreviewAvatar(localUrl);
    setAvatarUploading(true);

    try {
      const res = await authApi.uploadAvatar(file);
      if (res.success && res.avatarUrl) {
        setForm((prev) => ({ ...prev, avatarUrl: res.avatarUrl || '' }));
        setPreviewAvatar(res.avatarUrl);
        updateUser({ avatarUrl: res.avatarUrl });
        setSuccessMessage({
          vi: 'Tải ảnh đại diện mới thành công!',
          en: 'Profile photo updated.',
        });
      } else {
        // 4a2. Lỗi máy chủ -> Giữ nguyên ảnh cũ
        setAvatarError({
          vi: res.message || 'Không thể tải ảnh đại diện.',
          en: 'Unable to upload your photo. Your current photo was kept.',
        });
        setPreviewAvatar(user?.avatarUrl || '');
      }
    } catch (err: unknown) {
      setAvatarError({
        vi: err instanceof Error ? err.message : 'Không thể tải ảnh đại diện.',
        en: 'Unable to upload your photo. Your current photo was kept.',
      });
      setPreviewAvatar(user?.avatarUrl || '');
    } finally {
      setAvatarUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // 4 & 5. Lưu thay đổi hồ sơ cá nhân
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setAvatarError(null);

    // Kiểm tra tính hợp lệ
    const trimmedName = form.fullName.trim();
    if (!trimmedName) {
      setErrorMessage({
        vi: 'Họ và tên không được để trống.',
        en: 'Full name is required.',
      });
      return;
    }
    if (trimmedName.length > 100) {
      setErrorMessage({
        vi: 'Họ và tên không được vượt quá 100 ký tự.',
        en: 'Full name cannot exceed 100 characters.',
      });
      return;
    }

    const trimmedPhone = form.phoneNumber.trim();
    if (trimmedPhone) {
      const phoneRegex = /^(0|\+84)(3|5|7|8|9)[0-9]{8}$/;
      if (!phoneRegex.test(trimmedPhone)) {
        setErrorMessage({
          vi: 'Số điện thoại không hợp lệ. Vui lòng nhập định dạng 10 chữ số (Ví dụ: 0912345678 hoặc +84912345678).',
          en: 'Enter a valid Vietnamese phone number, such as 0912345678 or +84912345678.',
        });
        return;
      }
    }

    const isInstructor = user?.role === 'INSTRUCTOR';
    const payload = {
      fullName: trimmedName,
      phoneNumber: trimmedPhone,
      bio: isInstructor ? form.bio.trim() : undefined,
      avatarUrl: form.avatarUrl || undefined,
    };

    setSubmitting(true);
    try {
      const res = await authApi.updateProfile(payload);
      if (res.success && res.user) {
        updateUser(res.user);
        setSuccessMessage({
          vi: 'Cập nhật thông tin hồ sơ cá nhân thành công!',
          en: 'Profile updated successfully.',
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setErrorMessage({
          vi: res.message || 'Không thể cập nhật hồ sơ cá nhân.',
          en: 'Unable to update your profile. Check your details and try again.',
        });
      }
    } catch (err: unknown) {
      setErrorMessage({
        vi:
          err instanceof Error
            ? err.message
            : 'Lỗi kết nối máy chủ khi cập nhật.',
        en: 'Unable to save your changes. Please try again.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="profile-page-loading">
        <div className="profile-spinner" />
        <p>{en ? 'Loading profile...' : 'Đang tải thông tin hồ sơ...'}</p>
      </div>
    );
  }

  // PreCondition: Người dùng đã đăng nhập thành công vào hệ thống
  if (!isAuthenticated || !user) {
    return (
      <div className="profile-unauth-container">
        <div className="profile-unauth-card">
          <div className="profile-unauth-icon">
            <IconlyShield size={40} color="#111111" />
          </div>
          <h2>{en ? 'Sign in required' : 'Yêu cầu đăng nhập'}</h2>
          <p>
            {en
              ? 'Sign in to your Purrfect account to view and edit your profile.'
              : 'Vui lòng đăng nhập vào tài khoản Purrfect của bạn để truy cập và chỉnh sửa thông tin hồ sơ cá nhân.'}
          </p>
          <button
            type="button"
            className="profile-login-btn"
            onClick={() => navigate('/login')}
          >
            {en ? 'Sign in' : 'Đăng nhập ngay'}
          </button>
        </div>
      </div>
    );
  }

  const isInstructor = user.role === 'INSTRUCTOR';

  return (
    <div className="profile-page-wrapper">
      {/* Main Body Form */}
      <main className="profile-main-container">
        <div className="profile-card">
          {/* Thông báo thành công */}
          {successMessage && (
            <div className="profile-alert profile-alert--success" role="alert">
              <span className="alert-icon">
                <IconlyTick size={20} color="#059669" />
              </span>
              <div className="alert-content">
                <strong>{en ? 'Success!' : 'Thành công!'}</strong>{' '}
                {successMessage[language]}
              </div>
              <button
                type="button"
                className="alert-close"
                onClick={() => setSuccessMessage(null)}
                aria-label={en ? 'Close' : 'Đóng'}
              >
                <IconlyClose size={14} color="#059669" />
              </button>
            </div>
          )}

          {/* Thông báo lỗi cập nhật form */}
          {errorMessage && (
            <div className="profile-alert profile-alert--error" role="alert">
              <span className="alert-icon">
                <IconlyClose size={20} color="#dc2626" />
              </span>
              <div className="alert-content">
                <strong>{en ? 'Error' : 'Đã có lỗi xảy ra:'}</strong>{' '}
                {errorMessage[language]}
              </div>
              <button
                type="button"
                className="alert-close"
                onClick={() => setErrorMessage(null)}
                aria-label={en ? 'Close' : 'Đóng'}
              >
                <IconlyClose size={14} color="#dc2626" />
              </button>
            </div>
          )}

          {/* Cảnh báo lỗi tệp ảnh (Exception Flow 4a) */}
          {avatarError && (
            <div className="profile-alert profile-alert--warning" role="alert">
              <span className="alert-icon">
                <IconlyShield size={20} color="#d97706" />
              </span>
              <div className="alert-content">
                <strong>
                  {en ? 'Profile photo' : 'Cảnh báo định dạng ảnh:'}
                </strong>{' '}
                {avatarError[language]}
              </div>
              <button
                type="button"
                className="alert-close"
                onClick={() => setAvatarError(null)}
                aria-label={en ? 'Close' : 'Đóng'}
              >
                <IconlyClose size={14} color="#d97706" />
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="profile-form" noValidate>
            {/* Khối Ảnh đại diện */}
            <div className="profile-avatar-section">
              <div className="avatar-preview-wrap">
                {previewAvatar ? (
                  <img
                    src={previewAvatar}
                    alt={
                      form.fullName || (en ? 'Profile photo' : 'Ảnh đại diện')
                    }
                    className="avatar-preview-img"
                  />
                ) : (
                  <div className="avatar-fallback-circle">
                    {(form.fullName || user.email || 'P')
                      .charAt(0)
                      .toUpperCase()}
                  </div>
                )}

                {avatarUploading && (
                  <div className="avatar-upload-overlay">
                    <div className="avatar-upload-spinner" />
                    <span>{en ? 'Uploading...' : 'Đang tải...'}</span>
                  </div>
                )}

                <button
                  type="button"
                  className="avatar-change-btn"
                  onClick={() => fileInputRef.current?.click()}
                  title={
                    en
                      ? 'Change profile photo (up to 5 MB, JPG, PNG or WebP)'
                      : 'Thay đổi ảnh đại diện (Tối đa 5MB: .jpg, .png, .webp)'
                  }
                  disabled={avatarUploading}
                >
                  <IconlyImage size={16} color="#ffffff" />
                </button>
              </div>

              <div className="avatar-meta-info">
                <h3 className="avatar-meta-name">
                  {form.fullName || user.email}
                </h3>
                <span className={`role-badge role-${user.role.toLowerCase()}`}>
                  {user.role === 'INSTRUCTOR'
                    ? en
                      ? 'Instructor'
                      : 'Giảng viên'
                    : user.role === 'ADMIN'
                      ? en
                        ? 'Administrator'
                        : 'Quản trị viên'
                      : en
                        ? 'Student'
                        : 'Học viên'}
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAvatarFileChange}
                  style={{ display: 'none' }}
                />
              </div>
            </div>

            <div className="profile-form-divider" />

            {/* Thông tin cố định / Bảo mật tài khoản */}
            <div className="profile-section-title-group">
              <h2 className="profile-section-heading">
                {en ? 'Account information' : 'Thông tin tài khoản'}
              </h2>
            </div>

            <div className="profile-fields-grid">
              {/* Email đăng nhập (Readonly / Disabled) */}
              <div className="form-group">
                <label htmlFor="user-email" className="form-label">
                  {en ? 'Sign-in email' : 'Địa chỉ Email đăng nhập'}
                  <span className="label-badge-locked">
                    {en ? 'Read-only' : 'Cố định'}
                  </span>
                </label>
                <div className="input-locked-wrap">
                  <input
                    id="user-email"
                    type="email"
                    className="form-input form-input--disabled"
                    value={user.email}
                    disabled
                    readOnly
                  />
                  <span
                    className="input-lock-icon"
                    title={
                      en
                        ? 'Email cannot be edited'
                        : 'Email không thể chỉnh sửa'
                    }
                  >
                    <IconlyShield size={16} color="#94a3b8" />
                  </span>
                </div>
              </div>

              {/* Vai trò tài khoản (Readonly) */}
              <div className="form-group">
                <label htmlFor="user-role" className="form-label">
                  {en ? 'Account role' : 'Vai trò tài khoản'}
                  <span className="label-badge-locked">
                    {en ? 'Read-only' : 'Cố định'}
                  </span>
                </label>
                <div className="input-locked-wrap">
                  <input
                    id="user-role"
                    type="text"
                    className="form-input form-input--disabled"
                    value={
                      user.role === 'INSTRUCTOR'
                        ? en
                          ? 'Instructor'
                          : 'Giảng viên (Instructor)'
                        : user.role === 'ADMIN'
                          ? en
                            ? 'Administrator'
                            : 'Quản trị viên (Admin)'
                          : en
                            ? 'Student'
                            : 'Học viên (Student)'
                    }
                    disabled
                    readOnly
                  />
                  <span
                    className="input-lock-icon"
                    title={
                      en
                        ? 'Role assigned by an administrator'
                        : 'Vai trò do Admin phân quyền'
                    }
                  >
                    <IconlyUserGroup size={16} color="#94a3b8" />
                  </span>
                </div>
              </div>
            </div>

            <div className="profile-form-divider" />

            {/* Thông tin cá nhân cơ bản (Cho phép chỉnh sửa) */}
            <div className="profile-section-title-group">
              <h2 className="profile-section-heading">
                {en ? 'Personal information' : 'Thông tin cá nhân cơ bản'}
              </h2>
            </div>

            <div className="profile-fields-grid">
              {/* Họ và tên */}
              <div className="form-group">
                <label htmlFor="user-fullname" className="form-label required">
                  {en ? 'Full name' : 'Họ và tên'}
                </label>
                <div className="input-icon-wrap">
                  <input
                    id="user-fullname"
                    type="text"
                    className="form-input"
                    placeholder={
                      en ? 'Enter your full name' : 'Nhập họ và tên của bạn'
                    }
                    value={form.fullName}
                    maxLength={100}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, fullName: e.target.value }))
                    }
                    required
                  />
                  <span className="input-trailing-icon">
                    <IconlyEdit size={16} color="#94a3b8" />
                  </span>
                </div>
              </div>

              {/* Số điện thoại */}
              <div className="form-group">
                <label htmlFor="user-phone" className="form-label">
                  {en ? 'Phone number' : 'Số điện thoại'}
                </label>
                <div className="input-icon-wrap">
                  <input
                    id="user-phone"
                    type="tel"
                    className="form-input"
                    placeholder={
                      en ? 'Example: 0912345678' : 'Ví dụ: 0912345678'
                    }
                    value={form.phoneNumber}
                    maxLength={15}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        phoneNumber: e.target.value,
                      }))
                    }
                  />
                  <span className="input-trailing-icon">
                    <IconlyTimeCircle size={16} color="#94a3b8" />
                  </span>
                </div>
              </div>
            </div>

            {/*    Phần giới thiệu bản thân (Chỉ dành riêng cho Instructor) */}
            {isInstructor ? (
              <div className="form-group bio-form-group">
                <div className="bio-label-row">
                  <label htmlFor="user-bio" className="form-label">
                    {en ? 'Biography' : 'Giới thiệu bản thân (Bio)'}
                    <span className="label-badge-instructor">
                      {en ? 'Instructors only' : 'Dành riêng cho Giảng viên'}
                    </span>
                  </label>
                  <span
                    className={`bio-counter ${form.bio.length >= 500 ? 'bio-counter--limit' : ''}`}
                  >
                    {form.bio.length}/500 {en ? 'characters' : 'ký tự'}
                  </span>
                </div>
                <textarea
                  id="user-bio"
                  rows={4}
                  className="form-textarea"
                  placeholder={
                    en
                      ? 'Describe your experience, expertise, certifications and teaching approach...'
                      : 'Chia sẻ về quá trình công tác, chuyên môn chuyên sâu, các chứng chỉ quốc tế và định hướng giảng dạy của bạn...'
                  }
                  value={form.bio}
                  maxLength={500}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, bio: e.target.value }))
                  }
                />
              </div>
            ) : null}

            {/* Action Buttons */}
            <div className="profile-actions-bar">
              <button
                type="submit"
                className="btn-profile-primary"
                disabled={submitting || avatarUploading}
              >
                {submitting ? (
                  <>
                    <span className="btn-spinner" />
                    <span>
                      {en ? 'Saving changes...' : 'Đang lưu thay đổi...'}
                    </span>
                  </>
                ) : (
                  <>
                    <IconlyTick size={16} color="#ffffff" />
                    <span>{en ? 'Save changes' : 'Lưu thay đổi'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
};
