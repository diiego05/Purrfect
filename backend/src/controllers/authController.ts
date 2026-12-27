import { Request, Response } from 'express';

import multer from 'multer';

import { AuthRequest } from '../middlewares/auth';

import * as authService from '../services/authService';
import { ServiceError } from '../utils/ServiceError';

// Multer memory storage cho upload ảnh lên Cloudinary
const storage = multer.memoryStorage();

export const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // Giới hạn 5MB
});

const isProduction = process.env.NODE_ENV === 'production';

export const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: isProduction,
  sameSite: 'lax' as const,
  path: '/',
};

/**
 * OAuth callback phải đi qua public frontend origin. Vercel rewrite sẽ proxy
 * request này tới backend, nhờ đó cookie được tạo trên đúng domain mà app đang
 * chạy. Nếu callback trỏ thẳng tới Render thì cookie bị giữ ở domain backend.
 */
const getGoogleCallbackUrl = (): string => {
  const configured = process.env.GOOGLE_CALLBACK_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');

  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(
    /\/$/,
    '',
  );
  return `${clientUrl}/api/auth/google/callback`;
};

const getClientUrl = (): string =>
  (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');

export const setAuthCookies = (
  res: Response,
  accessToken: string,
  refreshToken?: string,
) => {
  res.cookie('accessToken', accessToken, {
    ...COOKIE_OPTIONS,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
  if (refreshToken) {
    res.cookie('refreshToken', refreshToken, {
      ...COOKIE_OPTIONS,
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    });
  }
};

export const clearAuthCookies = (res: Response) => {
  res.clearCookie('accessToken', COOKIE_OPTIONS);
  res.clearCookie('refreshToken', COOKIE_OPTIONS);
  res.clearCookie('purr_access_token', COOKIE_OPTIONS);
  res.clearCookie('purr_refresh_token', COOKIE_OPTIONS);
};

// 1. Kiểm tra Email: Nếu đã có -> Chuyển sang Login; Nếu chưa có -> Tự động gửi OTP REGISTER
export const checkEmail = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await authService.checkEmail(req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi kiểm tra email:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi kiểm tra email' });
  }
};

// 2. Gửi lại OTP đăng ký (Resend Register OTP)
export const resendRegisterOtp = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await authService.resendRegisterOtp(req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi gửi lại mã OTP' });
  }
};

// 2.1 Xác thực OTP đăng ký trước khi nhập thông tin & mật khẩu
export const verifyRegisterOtp = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await authService.verifyRegisterOtp(req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi kiểm tra mã OTP' });
  }
};

// 3. Đăng nhập
export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await authService.login(req.body);
    setAuthCookies(res, result.accessToken, result.refreshToken);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi đăng nhập:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi đăng nhập' });
  }
};

// 4. Đăng ký tài khoản (Mặc định STUDENT + Bắt buộc xác thực OTP gửi về email)
export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await authService.register(req.body);
    setAuthCookies(res, result.accessToken, result.refreshToken);
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi đăng ký:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi tạo tài khoản' });
  }
};

// 5. Cấp lại Access Token từ Refresh Token (7 ngày)
export const refreshTokenHandler = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const refreshToken =
      req.body.refreshToken || (req as any).cookies?.refreshToken;
    const result = await authService.renewAccessToken(refreshToken);
    setAuthCookies(res, result.accessToken);
    res.json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(401).json({
      success: false,
      message: 'Refresh token không hợp lệ hoặc đã hết hạn',
    });
  }
};

// 6. Yêu cầu mã OTP Quên mật khẩu
export const forgotPassword = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await authService.forgotPassword(req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi forgot password:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi gửi mã khôi phục mật khẩu',
    });
  }
};

// 7. Xác thực mã OTP
export const verifyOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await authService.verifyOtp(req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi kiểm tra OTP:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi kiểm tra OTP' });
  }
};

// 8. Đặt lại mật khẩu mới
export const resetPassword = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await authService.resetPassword(req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi reset password:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi đổi mật khẩu' });
  }
};

// 8.1 Đặt mật khẩu mới cho tài khoản Google (không cần OTP)
// Bảo mật: chỉ cho phép nếu user có googleId và CHƯA có passwordHash
export const setGooglePassword = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await authService.setGooglePassword(req.body);
    setAuthCookies(res, result.accessToken, result.refreshToken);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi set google password:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi tạo mật khẩu' });
  }
};

// 9. Tải ảnh đại diện lên Cloudinary (Dùng Cloudinary lưu ảnh avatar)
export const uploadAvatar = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    res.json(await authService.uploadAvatar(req.file, req.user));
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi upload avatar:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi tải ảnh lên' });
  }
};

// 10. Cập nhật hồ sơ cá nhân
export const updateProfile = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await authService.updateProfile(req.user, req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi cập nhật hồ sơ cá nhân:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi cập nhật hồ sơ cá nhân',
    });
  }
};

// 10. Đăng xuất
export const logout = async (req: Request, res: Response): Promise<void> => {
  try {
    const refreshToken =
      req.body?.refreshToken || (req as any).cookies?.refreshToken;
    await authService.revokeRefreshToken(refreshToken);
    clearAuthCookies(res);
    res.json({ success: true, message: 'Đăng xuất thành công' });
  } catch {
    clearAuthCookies(res);
    res.json({ success: true, message: 'Đăng xuất thành công' });
  }
};

// 11. Lấy thông tin user hiện tại
export const getMe = async (req: AuthRequest, res: Response): Promise<void> => {
  if (!req.user) {
    res.status(401).json({ success: false, message: 'Chưa xác thực' });
    return;
  }

  res.json({
    success: true,
    user: {
      id: req.user._id,
      email: req.user.email,
      fullName: req.user.fullName,
      role: req.user.role,
      avatarUrl: req.user.avatarUrl,
      phoneNumber: req.user.phoneNumber,
      bio: req.user.bio,
      purrPoints: req.user.purrPoints || 0,
      onboardingCompleted: req.user.onboardingCompleted ?? false,
    },
  });
};

// 12. Google OAuth URL
export const getGoogleAuthUrl = (
  _req: Request,
  res: Response,
): Promise<void> => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const callbackUrl = getGoogleCallbackUrl();

  if (!clientId) {
    res.json({
      success: false,
      configured: false,
      message: 'Chưa cấu hình GOOGLE_CLIENT_ID trong backend/.env',
      url: null,
    });
    return Promise.resolve();
  }

  const rootUrl = 'https://accounts.google.com/o/oauth2/v2/auth';
  const options = {
    redirect_uri: callbackUrl,
    client_id: clientId,
    access_type: 'offline',
    response_type: 'code',
    prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/userinfo.profile',
      'https://www.googleapis.com/auth/userinfo.email',
    ].join(' '),
  };

  const qs = new URLSearchParams(options);
  res.json({
    success: true,
    configured: true,
    url: `${rootUrl}?${qs.toString()}`,
  });
  return Promise.resolve();
};

// 13. Xử lý Google OAuth Callback
export const handleGoogleCallback = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const code = req.query.code as string;
  const clientUrl = getClientUrl();

  if (!code) {
    res.redirect(`${clientUrl}/login?auth_error=missing_google_code`);
    return;
  }

  try {
    const result = await authService.authenticateGoogleUser(
      code,
      getGoogleCallbackUrl(),
    );
    if ('failure' in result) {
      res.redirect(`${clientUrl}/login?auth_error=${result.failure}`);
      return;
    }
    const { accessToken, refreshToken } = result;
    setAuthCookies(res, accessToken, refreshToken);

    res.redirect(`${clientUrl}/?google_login=success`);
  } catch (error) {
    console.error('Lỗi trong Google Callback:', error);
    res.redirect(`${clientUrl}/login?auth_error=google_internal_error`);
  }
};
