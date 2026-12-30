import crypto from 'crypto';
import { User as Account } from '../domain/accounts';
import cloudinary from '../config/cloudinary';

import bcrypt from 'bcryptjs';

import jwt from 'jsonwebtoken';

import { User } from '../models/User';

import { Otp } from '../models/Otp';

import { RefreshToken } from '../models/RefreshToken';

import { sendOtpEmail } from '../utils/mailer';

import type { IUser } from '../models/User';
import { ServiceError } from '../utils/ServiceError';

// Hàm tạo Access Token (7 ngày) và Refresh Token (30 ngày)
export const generateTokens = async (
  userId: string,
  email: string,
  role: string,
) => {
  const secret = process.env.JWT_SECRET || 'purrfect_secret_key_learnova_2026';
  const refreshSecret =
    process.env.REFRESH_TOKEN_SECRET ||
    'purrfect_refresh_secret_key_learnova_2026';

  const accessToken = jwt.sign({ id: userId, email, role }, secret, {
    expiresIn: '7d',
  });
  const refreshToken = jwt.sign(
    { id: userId, email, nonce: crypto.randomBytes(16).toString('hex') },
    refreshSecret,
    { expiresIn: '30d' },
  );

  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await RefreshToken.create({
    userId,
    token: refreshToken,
    expiresAt,
  });

  return { accessToken, refreshToken };
};
export async function resendRegisterOtp(input: Record<string, any>) {
  const { email } = input;
  if (!email) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng cung cấp email',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();

  // Đếm tổng số OTP REGISTER đã tạo trong vòng 15 phút qua
  const totalOtps = await Otp.countDocuments({
    email: normalizedEmail,
    type: 'REGISTER',
    createdAt: { $gte: new Date(Date.now() - 15 * 60 * 1000) },
  });

  const MAX_RESENDS = 3;
  // totalOtps = 1 (lần đầu tạo khi nhập email).
  // Gửi lại lần 1 -> totalOtps lúc này là 1 -> cho phép.
  // Gửi lại lần 2 -> totalOtps = 2 -> cho phép.
  // Gửi lại lần 3 -> totalOtps = 3 -> cho phép.
  // Gửi lại lần 4 -> totalOtps = 4 (đã gửi lại đủ 3 lần) -> từ chối!
  if (totalOtps >= MAX_RESENDS + 1) {
    throw new ServiceError(429, {
      success: false,
      message:
        'Bạn đã đạt giới hạn tối đa 3 lần gửi lại mã OTP. Vui lòng thử lại sau 15 phút.',
      remainingResends: 0,
    });
  }

  // Kiểm tra giới hạn 60 giây trước khi cho phép gửi lại mã mới
  const lastOtp = await Otp.findOne({
    email: normalizedEmail,
    type: 'REGISTER',
  }).sort({ createdAt: -1 });

  if (lastOtp && lastOtp.createdAt) {
    const elapsedMs = Date.now() - new Date(lastOtp.createdAt).getTime();
    const cooldownMs = 60 * 1000; // 60 giây
    if (elapsedMs < cooldownMs) {
      const remainingSec = Math.ceil((cooldownMs - elapsedMs) / 1000);
      throw new ServiceError(429, {
        success: false,
        message: `Vui lòng đợi ${remainingSec} giây trước khi yêu cầu gửi lại mã OTP mới`,
        remainingSec,
      });
    }
  }

  const otpCode = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 phút

  await Otp.updateMany(
    { email: normalizedEmail, type: 'REGISTER', isUsed: false },
    { $set: { isUsed: true } },
  );

  const otpRecord = new Otp({
    email: normalizedEmail,
    code: otpCode,
    type: 'REGISTER',
    expiresAt,
    isUsed: false,
  });
  await otpRecord.save();

  console.log(
    `[AUTH-OTP] Gửi lại mã OTP đăng ký cho ${normalizedEmail}: ${otpCode}`,
  );
  await sendOtpEmail(normalizedEmail, otpCode, 'REGISTER');

  // Sau khi tạo OTP này, số lượt gửi lại còn lại là:
  const remainingResends = Math.max(0, MAX_RESENDS - totalOtps);

  return {
    success: true,
    message: 'Mã xác nhận OTP mới đã được gửi đến email của bạn.',
    remainingResends,
  };
}

export async function verifyRegisterOtp(input: Record<string, any>) {
  // Frontend gửi trường `otp`; vẫn chấp nhận `code` để tương thích API cũ.
  const { email, code, otp } = input;
  const verificationCode = String(code || otp || '').trim();
  if (!email || !verificationCode) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng cung cấp email và mã OTP',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const otpRecord = await Otp.findOne({
    email: normalizedEmail,
    code: verificationCode,
    type: 'REGISTER',
    isUsed: false,
    expiresAt: { $gt: new Date() },
  });

  if (!otpRecord) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã xác nhận không đúng hoặc đã hết hạn (5 phút)',
    });
  }

  return {
    success: true,
    message: 'Mã xác nhận hợp lệ',
  };
}

export async function login(input: Record<string, any>) {
  const { email, password } = input;

  if (!email || !password) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng điền đầy đủ email và mật khẩu',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    throw new ServiceError(404, {
      success: false,
      message: 'Tài khoản không tồn tại trên hệ thống',
    });
  }

  if (user.status === 'BLOCKED') {
    if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
      const unlockDate = new Date(user.lockedUntil).toLocaleDateString('vi-VN');
      throw new ServiceError(403, {
        success: false,
        message: `Tài khoản của bạn đã bị tạm khóa do vi phạm tiêu chuẩn cộng đồng. Tài khoản sẽ được mở khóa vào ngày ${unlockDate}.`,
      });
    }
    throw new ServiceError(403, {
      success: false,
      message: 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ hỗ trợ.',
    });
  }

  if (!user.passwordHash) {
    throw new ServiceError(400, {
      success: false,
      message:
        'Tài khoản này được đăng ký qua Google. Vui lòng đăng nhập bằng Google hoặc bấm Quên mật khẩu để đặt mật khẩu mới.',
    });
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mật khẩu không chính xác',
    });
  }

  const { accessToken, refreshToken } = await generateTokens(
    user._id.toString(),
    user.email,
    user.role,
  );

  return {
    success: true,
    message: 'Đăng nhập thành công',
    token: accessToken,
    accessToken,
    refreshToken,
    user: {
      id: user._id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      avatarUrl: user.avatarUrl,
      phoneNumber: user.phoneNumber,
      purrPoints: user.purrPoints || 0,
      onboardingCompleted: user.onboardingCompleted ?? false,
    },
  };
}

export async function register(input: Record<string, any>) {
  const { email, password, fullName, phoneNumber, otpCode } = input;

  if (!email || !password || !otpCode) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng điền đầy đủ email, mật khẩu và mã OTP',
    });
  }

  if (password.length < 6) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mật khẩu phải có ít nhất 6 ký tự',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    throw new ServiceError(400, {
      success: false,
      message: 'Email này đã được sử dụng. Vui lòng đăng nhập.',
    });
  }

  // Kiểm tra mã OTP REGISTER
  const otpRecord = await Otp.findOne({
    email: normalizedEmail,
    code: String(otpCode).trim(),
    type: 'REGISTER',
    isUsed: false,
    expiresAt: { $gt: new Date() },
  });

  if (!otpRecord) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã OTP không đúng hoặc đã hết hạn',
    });
  }

  // Đánh dấu OTP đã dùng
  otpRecord.isUsed = true;
  await otpRecord.save();

  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash(password, salt);

  // Mặc định vai trò là STUDENT theo yêu cầu
  const newUser = new User({
    email: normalizedEmail,
    passwordHash,
    fullName: fullName?.trim() || normalizedEmail.split('@')[0],
    phoneNumber: phoneNumber || '',
    role: 'STUDENT',
    status: 'ACTIVE',
    avatarUrl: `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(normalizedEmail)}`,
  });

  await newUser.save();

  const { accessToken, refreshToken } = await generateTokens(
    newUser._id.toString(),
    newUser.email,
    newUser.role,
  );

  return {
    success: true,
    message: 'Đăng ký tài khoản thành công',
    token: accessToken,
    accessToken,
    refreshToken,
    user: {
      id: newUser._id,
      email: newUser.email,
      fullName: newUser.fullName,
      role: newUser.role,
      avatarUrl: newUser.avatarUrl,
      phoneNumber: newUser.phoneNumber,
      purrPoints: 0,
      onboardingCompleted: false,
    },
  };
}

export async function forgotPassword(input: Record<string, any>) {
  const { email } = input;
  if (!email) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng nhập địa chỉ email',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy tài khoản với email này',
    });
  }

  const otpCode = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 phút

  await Otp.updateMany(
    { email: normalizedEmail, type: 'FORGOT_PASSWORD', isUsed: false },
    { $set: { isUsed: true } },
  );

  const otpRecord = new Otp({
    userId: user._id,
    email: normalizedEmail,
    code: otpCode,
    type: 'FORGOT_PASSWORD',
    expiresAt,
    isUsed: false,
  });
  await otpRecord.save();

  console.log(
    `[AUTH-OTP] Mã OTP khôi phục mật khẩu cho ${normalizedEmail}: ${otpCode}`,
  );
  await sendOtpEmail(normalizedEmail, otpCode, 'FORGOT_PASSWORD');

  return {
    success: true,
    message: 'Mã xác nhận OTP đã được gửi đến email của bạn',
  };
}

export async function verifyOtp(input: Record<string, any>) {
  const { email, code } = input;
  if (!email || !code) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng cung cấp email và mã OTP',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const otpRecord = await Otp.findOne({
    email: normalizedEmail,
    code: code.trim(),
    type: 'FORGOT_PASSWORD',
    isUsed: false,
    expiresAt: { $gt: new Date() },
  });

  if (!otpRecord) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã xác nhận không đúng hoặc đã hết hạn',
    });
  }

  return {
    success: true,
    message: 'Mã xác nhận hợp lệ',
  };
}

export async function resetPassword(input: Record<string, any>) {
  const { email, code, newPassword } = input;
  if (!email || !code || !newPassword) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng điền đầy đủ thông tin',
    });
  }

  if (newPassword.length < 6) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mật khẩu mới phải có ít nhất 6 ký tự',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const otpRecord = await Otp.findOne({
    email: normalizedEmail,
    code: code.trim(),
    type: 'FORGOT_PASSWORD',
    isUsed: false,
    expiresAt: { $gt: new Date() },
  });

  if (!otpRecord) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã OTP không hợp lệ hoặc đã hết hạn',
    });
  }

  const user = await User.findOne({ email: normalizedEmail });
  if (!user) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy người dùng',
    });
  }

  otpRecord.isUsed = true;
  await otpRecord.save();

  const salt = await bcrypt.genSalt(10);
  new Account(String(user._id), user).changePassword(
    await bcrypt.hash(newPassword, salt),
  );
  await user.save();

  return {
    success: true,
    message: 'Đổi mật khẩu thành công! Bạn có thể đăng nhập ngay.',
  };
}

export async function setGooglePassword(input: Record<string, any>) {
  const { email, password } = input;
  if (!email || !password) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng cung cấp email và mật khẩu',
    });
  }

  if (password.length < 6) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mật khẩu phải có ít nhất 6 ký tự',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy tài khoản',
    });
  }

  // Chỉ cho phép nếu là tài khoản Google (có googleId) và chưa có mật khẩu
  if (!user.googleId) {
    throw new ServiceError(403, {
      success: false,
      message: 'Tài khoản này không phải Google. Vui lòng dùng Quên mật khẩu.',
    });
  }

  if (user.passwordHash) {
    throw new ServiceError(403, {
      success: false,
      message:
        'Tài khoản đã có mật khẩu. Vui lòng đăng nhập hoặc dùng Quên mật khẩu.',
    });
  }

  const salt = await bcrypt.genSalt(10);
  new Account(String(user._id), user).changePassword(
    await bcrypt.hash(password, salt),
  );
  await user.save();

  const { accessToken, refreshToken } = await generateTokens(
    user._id.toString(),
    user.email,
    user.role,
  );

  return {
    success: true,
    message: 'Tạo mật khẩu thành công! Đang đăng nhập...',
    accessToken,
    token: accessToken,
    refreshToken,
    user: {
      id: user._id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      avatarUrl: user.avatarUrl,
      phoneNumber: user.phoneNumber,
    },
  };
}
export async function checkEmail(input: Record<string, any>) {
  const { email } = input;
  if (!email || typeof email !== 'string') {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng cung cấp địa chỉ email hợp lệ',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = await User.findOne({ email: normalizedEmail });

  if (existingUser) {
    return {
      success: true,
      exists: true,
      email: normalizedEmail,
      user: {
        email: existingUser.email,
        fullName: existingUser.fullName,
        avatarUrl: existingUser.avatarUrl,
        hasPassword: !!existingUser.passwordHash,
        isGoogleAccount: !!existingUser.googleId,
        isBlocked: existingUser.status === 'BLOCKED',
      },
    };
  }

  // Email chưa có trên hệ thống -> Sinh mã OTP và gửi về email
  const otpCode = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 phút

  await Otp.updateMany(
    { email: normalizedEmail, type: 'REGISTER', isUsed: false },
    { $set: { isUsed: true } },
  );

  const otpRecord = new Otp({
    email: normalizedEmail,
    code: otpCode,
    type: 'REGISTER',
    expiresAt,
    isUsed: false,
  });
  await otpRecord.save();

  console.log(
    `[AUTH-OTP] Mã OTP đăng ký tài khoản cho ${normalizedEmail}: ${otpCode}`,
  );
  await sendOtpEmail(normalizedEmail, otpCode, 'REGISTER');

  return {
    success: true,
    exists: false,
    email: normalizedEmail,
    message: 'Mã xác nhận OTP đã được gửi đến email của bạn',
    remainingResends: 3,
  };
}

export async function updateProfile(
  actor: IUser | undefined,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, {
      success: false,
      message: 'Bạn chưa đăng nhập',
    });
  }

  const { fullName, phoneNumber, bio, avatarUrl } = input;
  const account = new Account(String(actor._id), actor);

  // (Bỏ qua hoàn toàn input.email và input.role nếu client gửi kèm)

  // 1. Kiểm tra họ và tên
  if (fullName !== undefined) {
    const trimmedName = String(fullName).trim();
    if (!trimmedName) {
      throw new ServiceError(400, {
        success: false,
        message: 'Họ và tên không được để trống',
      });
    }
    if (trimmedName.length > 100) {
      throw new ServiceError(400, {
        success: false,
        message: 'Họ và tên không được vượt quá 100 ký tự',
      });
    }
    account.updateProfile({ fullName: trimmedName });
  }

  // 2. Kiểm tra số điện thoại (nếu có cung cấp)
  if (phoneNumber !== undefined) {
    const trimmedPhone = String(phoneNumber).trim();
    if (trimmedPhone) {
      const phoneRegex = /^(0|\+84)(3|5|7|8|9)[0-9]{8}$/;
      if (!phoneRegex.test(trimmedPhone)) {
        throw new ServiceError(400, {
          success: false,
          message:
            'Số điện thoại không đúng định dạng Việt Nam (Ví dụ: 0912345678 hoặc +84912345678)',
        });
      }
    }
    account.updateProfile({ phoneNumber: trimmedPhone });
  }

  if (bio !== undefined) {
    if (actor.role === 'INSTRUCTOR') {
      const trimmedBio = String(bio).trim();
      if (trimmedBio.length > 500) {
        throw new ServiceError(400, {
          success: false,
          message: 'Phần giới thiệu bản thân không được vượt quá 500 ký tự',
        });
      }
      account.updateProfile({ bio: trimmedBio });
    }
  }

  // 3. Cập nhật ảnh đại diện nếu có
  if (avatarUrl !== undefined && typeof avatarUrl === 'string') {
    account.updateProfile({ avatarUrl: avatarUrl.trim() });
  }

  await actor.save();

  return {
    success: true,
    message: 'Cập nhật thông tin hồ sơ cá nhân thành công!',
    user: {
      id: actor._id,
      email: actor.email,
      fullName: actor.fullName,
      role: actor.role,
      avatarUrl: actor.avatarUrl,
      phoneNumber: actor.phoneNumber,
      bio: actor.bio,
      purrPoints: actor.purrPoints || 0,
      onboardingCompleted: actor.onboardingCompleted ?? false,
    },
  };
}

export async function renewAccessToken(refreshToken: string | undefined) {
  if (typeof refreshToken !== 'string' || !refreshToken) {
    throw new ServiceError(400, {
      success: false,
      message: 'Thiếu refresh token',
    });
  }

  // Keep the token as a primitive string and reject MongoDB operator syntax.
  // JWT implementations may use different alphabets/lengths, so validation
  // must not impose a format that is stricter than the token provider.
  if (
    refreshToken.length < 3 ||
    refreshToken.length > 4096 ||
    refreshToken.includes('$') ||
    refreshToken.includes('{') ||
    refreshToken.includes('}')
  ) {
    throw new ServiceError(401, {
      success: false,
      message: 'Refresh token không hợp lệ hoặc đã hết hạn',
    });
  }
  const tokenDoc = await RefreshToken.findOne({ token: refreshToken });
  if (!tokenDoc || tokenDoc.expiresAt < new Date()) {
    throw new ServiceError(401, {
      success: false,
      message: 'Refresh token không hợp lệ hoặc đã hết hạn',
    });
  }

  const refreshSecret =
    process.env.REFRESH_TOKEN_SECRET ||
    'purrfect_refresh_secret_key_learnova_2026';
  const decoded = jwt.verify(refreshToken, refreshSecret) as {
    id: string;
    email: string;
  };

  const user = await User.findById(decoded.id);
  if (!user || user.status === 'BLOCKED') {
    throw new ServiceError(403, {
      success: false,
      message: 'Tài khoản không hợp lệ hoặc bị khóa',
    });
  }

  const secret = process.env.JWT_SECRET || 'purrfect_secret_key_learnova_2026';
  const newAccessToken = jwt.sign(
    { id: user._id, email: user.email, role: user.role },
    secret,
    { expiresIn: '7d' },
  );

  return {
    success: true,
    token: newAccessToken,
    accessToken: newAccessToken,
  };
}

export async function authenticateGoogleUser(
  code: string,
  callbackUrl: string,
) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return { failure: 'google_oauth_not_configured' } as const;
  }

  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: callbackUrl,
      grant_type: 'authorization_code',
    }),
  });

  const tokenData = (await tokenResponse.json()) as {
    access_token?: string;
    error?: string;
  };
  if (!tokenResponse.ok || !tokenData.access_token) {
    console.error('Google token error:', tokenData);
    return { failure: 'google_token_exchange_failed' } as const;
  }

  const userResponse = await fetch(
    'https://www.googleapis.com/oauth2/v2/userinfo',
    {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    },
  );
  const googleUser = (await userResponse.json()) as {
    email?: string;
    name?: string;
    picture?: string;
    id?: string;
  };

  if (!googleUser || !googleUser.email) {
    return { failure: 'cannot_fetch_google_user' } as const;
  }

  const normalizedEmail = googleUser.email.toLowerCase();
  let user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    user = new User({
      email: normalizedEmail,
      fullName: googleUser.name || normalizedEmail.split('@')[0],
      avatarUrl: googleUser.picture || '',
      googleId: googleUser.id,
      role: 'STUDENT',
      status: 'ACTIVE',
    });
    await user.save();
  } else {
    if (!user.googleId) user.googleId = googleUser.id;
    if (!user.avatarUrl && googleUser.picture)
      user.avatarUrl = googleUser.picture;
    await user.save();
  }

  const { accessToken, refreshToken } = await generateTokens(
    user._id.toString(),
    user.email,
    user.role,
  );

  return { accessToken, refreshToken };
}

export async function revokeRefreshToken(refreshToken?: string) {
  if (typeof refreshToken === 'string' && refreshToken) {
    await RefreshToken.deleteOne({ token: { $eq: refreshToken } });
  }
}

export async function uploadAvatar(
  file: Express.Multer.File | undefined,
  actor: IUser | undefined,
) {
  if (!file) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng chọn tệp hình ảnh để tải lên',
    });
  }

  if (!actor) {
    throw new ServiceError(401, {
      success: false,
      message: 'Bạn chưa đăng nhập',
    });
  }

  const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
  const ext = file.originalname
    ? file.originalname.split('.').pop()?.toLowerCase()
    : '';
  const allowedExts = ['jpg', 'jpeg', 'png', 'webp'];
  const isMimeValid = allowedMimeTypes.includes(file.mimetype);
  const isExtValid = ext ? allowedExts.includes(ext) : false;

  if (!isMimeValid && !isExtValid) {
    throw new ServiceError(400, {
      success: false,
      code: 'INVALID_IMAGE_FORMAT',
      message:
        'Tệp tin ảnh đại diện không hợp lệ (sai định dạng). Chỉ chấp nhận các định dạng .jpg, .png hoặc .webp.',
    });
  }

  if (file.size > 5 * 1024 * 1024) {
    throw new ServiceError(400, {
      success: false,
      code: 'FILE_TOO_LARGE',
      message:
        'Tệp tin ảnh đại diện không hợp lệ (vượt quá dung lượng cho phép > 5MB).',
    });
  }

  const result = await new Promise<{ secure_url: string }>(
    (resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: 'purrfect/avatars',
          transformation: [
            { width: 300, height: 300, crop: 'fill', gravity: 'face' },
          ],
        },
        (err, result) => {
          if (err || !result) {
            console.error('Cloudinary upload error:', err);
            reject(
              new ServiceError(500, {
                success: false,
                message: 'Lỗi tải ảnh lên Cloudinary',
              }),
            );
            return;
          }
          resolve(result);
        },
      );
      stream.end(file.buffer);
    },
  );

  actor!.avatarUrl = result.secure_url;
  await actor!.save();

  return {
    success: true,
    message: 'Tải ảnh đại diện lên Cloudinary thành công',
    avatarUrl: result.secure_url,
    user: {
      id: actor!._id,
      email: actor!.email,
      fullName: actor!.fullName,
      role: actor!.role,
      avatarUrl: result.secure_url,
      phoneNumber: actor!.phoneNumber,
      bio: actor!.bio,
    },
  };
}
