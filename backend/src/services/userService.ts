import { User as Account } from '../domain/accounts';
import type { UserRole, UserStatus } from '../models/User';

import { User } from '../models/User';

import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import type { ParsedQs } from 'qs';
import type { IUser } from '../models/User';
import { ServiceError } from '../utils/ServiceError';

export async function getAllUsers(filters: ParsedQs) {
  const { search, role, status, page = 1, limit = 50 } = filters;

  const query: Record<string, unknown> = {};

  if (search && typeof search === 'string' && search.trim()) {
    const term = search.trim();
    const escapedTerm = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    query.$or = [
      { fullName: { $regex: escapedTerm, $options: 'i' } },
      { email: { $regex: escapedTerm, $options: 'i' } },
      { phoneNumber: { $regex: escapedTerm, $options: 'i' } },
    ];
  }

  if (role && role !== 'ALL') {
    query.role = role;
  }

  if (status && status !== 'ALL') {
    query.status = status;
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.max(1, Math.min(100, Number(limit) || 50));
  const skip = (pageNum - 1) * limitNum;

  const [
    users,
    total,
    totalUsers,
    totalStudents,
    totalInstructors,
    totalAdmins,
    totalBlocked,
  ] = await Promise.all([
    User.find(query)
      .select('-passwordHash')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean(),
    User.countDocuments(query),
    User.countDocuments({}),
    User.countDocuments({ role: 'STUDENT' }),
    User.countDocuments({ role: 'INSTRUCTOR' }),
    User.countDocuments({ role: 'ADMIN' }),
    User.countDocuments({ status: 'BLOCKED' }),
  ]);

  return {
    success: true,
    data: {
      users,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      stats: {
        totalUsers,
        totalStudents,
        totalInstructors,
        totalAdmins,
        totalBlocked,
      },
    },
  };
}

export async function toggleUserStatus(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  const { id } = params;
  const { status } = input;

  if (!['ACTIVE', 'BLOCKED'].includes(status)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Trạng thái không hợp lệ (phải là ACTIVE hoặc BLOCKED)',
    });
  }

  // Không cho phép tự khóa chính mình
  if (actor?._id.toString() === id) {
    throw new ServiceError(400, {
      success: false,
      message: 'Bạn không thể tự khóa tài khoản của chính mình',
    });
  }

  const account = new Account(String(id));
  if (status === 'ACTIVE') account.unblock();
  else account.block();
  const updateFields = account.changes;

  const user = await User.findByIdAndUpdate(
    id,
    { $set: updateFields },
    { new: true, runValidators: true },
  ).select('-passwordHash');

  if (!user) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy người dùng',
    });
  }

  return {
    success: true,
    message:
      status === 'BLOCKED'
        ? 'Đã khóa tài khoản người dùng thành công'
        : 'Đã mở khóa tài khoản người dùng thành công',
    data: user,
  };
}

export async function updateUserRole(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  const { id } = params;
  const { role } = input;

  if (!['STUDENT', 'INSTRUCTOR', 'ADMIN'].includes(role)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vai trò không hợp lệ (phải là STUDENT, INSTRUCTOR hoặc ADMIN)',
    });
  }

  // Nếu tự hạ quyền chính mình, kiểm tra xem còn Admin nào khác không
  if (actor?._id.toString() === id && role !== 'ADMIN') {
    const adminCount = await User.countDocuments({
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    if (adminCount <= 1) {
      throw new ServiceError(400, {
        success: false,
        message: 'Hệ thống cần ít nhất một Quản trị viên đang hoạt động',
      });
    }
  }

  const user = await User.findByIdAndUpdate(
    id,
    { role },
    { new: true, runValidators: true },
  ).select('-passwordHash');

  if (!user) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy người dùng',
    });
  }

  return {
    success: true,
    message: `Đã cập nhật vai trò người dùng thành ${role}`,
    data: user,
  };
}

export async function updateUserPoints(
  params: Record<string, string | string[]>,
  input: {
    points: number;
    mode?: 'SET' | 'ADD';
  },
) {
  const { id } = params;
  const { points, mode = 'SET' } = input;

  const numPoints = Number(points);
  if (Number.isNaN(numPoints)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Điểm PurrPoint không hợp lệ',
    });
  }

  const user = await User.findById(id);
  if (!user) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy người dùng',
    });
  }

  if (mode === 'ADD') {
    user.purrPoints = Math.max(0, (user.purrPoints || 0) + numPoints);
  } else {
    user.purrPoints = Math.max(0, numPoints);
  }

  await user.save();

  return {
    success: true,
    message: `Đã cập nhật điểm PurrPoint thành công: ${user.purrPoints.toLocaleString('vi-VN')} points`,
    data: {
      id: user._id,
      fullName: user.fullName,
      email: user.email,
      purrPoints: user.purrPoints,
    },
  };
}

export async function createUser(input: Record<string, any>) {
  const {
    email,
    fullName,
    password,
    role = 'STUDENT',
    status = 'ACTIVE',
    phoneNumber = '',
  } = input;

  if (!email || !email.trim()) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng cung cấp địa chỉ email',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw new ServiceError(400, {
      success: false,
      message: 'Địa chỉ email này đã tồn tại trong hệ thống',
    });
  }

  const rawPassword = password || crypto.randomBytes(24).toString('base64url');
  const passwordHash = await bcrypt.hash(rawPassword, 10);

  const newUser = await User.create({
    email: normalizedEmail,
    fullName: fullName?.trim() || '',
    phoneNumber: phoneNumber?.trim() || '',
    passwordHash,
    role,
    status,
    onboardingCompleted: true,
  });

  const userResponse = newUser.toObject() as unknown as Record<string, unknown>;
  delete userResponse.passwordHash;

  return {
    success: true,
    message: 'Đã tạo tài khoản người dùng mới thành công',
    data: userResponse,
  };
}

export async function deleteUser(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  const { id } = params;

  if (actor?._id.toString() === id) {
    throw new ServiceError(400, {
      success: false,
      message: 'Bạn không thể tự xóa tài khoản của chính mình',
    });
  }

  const user = await User.findByIdAndDelete(id);
  if (!user) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy người dùng để xóa',
    });
  }

  return {
    success: true,
    message: 'Đã xóa người dùng khỏi hệ thống thành công',
  };
}

interface SampleUserItem {
  email: string;
  fullName: string;
  phoneNumber: string;
  role: UserRole;
  status: UserStatus;
  passwordHash: string;
  onboardingCompleted: boolean;
  bio: string;
}

/**
 * Seed initial sample users if the user collection is empty or has only 1 user
 */
export const seedDefaultUsersIfEmpty = async (): Promise<void> => {
  try {
    const count = await User.countDocuments();
    if (count < 3) {
      const defaultPassword = process.env.DEFAULT_USER_PASSWORD;
      if (!defaultPassword) {
        throw new Error(
          'DEFAULT_USER_PASSWORD must be configured before seeding users',
        );
      }
      const defaultPasswordHash = await bcrypt.hash(defaultPassword, 10);

      const sampleUsers: SampleUserItem[] = [
        {
          email: 'admin@purrfect.io',
          fullName: 'Nguyễn Văn Admin',
          phoneNumber: '0901234567',
          role: 'ADMIN',
          status: 'ACTIVE',
          passwordHash: defaultPasswordHash,
          onboardingCompleted: true,
          bio: 'Quản trị viên trưởng hệ thống Purrfect Academy',
        },
        {
          email: 'instructor.minh@purrfect.io',
          fullName: 'ThS. Nguyễn Quang Minh',
          phoneNumber: '0912345678',
          role: 'INSTRUCTOR',
          status: 'ACTIVE',
          passwordHash: defaultPasswordHash,
          onboardingCompleted: true,
          bio: 'Chuyên gia đào tạo Full-stack Development với 10 năm kinh nghiệm',
        },
        {
          email: 'instructor.linh@purrfect.io',
          fullName: 'Hoàng Mai Linh',
          phoneNumber: '0923456789',
          role: 'INSTRUCTOR',
          status: 'ACTIVE',
          passwordHash: defaultPasswordHash,
          onboardingCompleted: true,
          bio: 'Senior Product Designer tại Grab, Cố vấn UI/UX',
        },
        {
          email: 'instructor.khoa@purrfect.io',
          fullName: 'TS. Trần Anh Khoa',
          phoneNumber: '0934567890',
          role: 'INSTRUCTOR',
          status: 'ACTIVE',
          passwordHash: defaultPasswordHash,
          onboardingCompleted: true,
          bio: 'Tiến sĩ Khoa học Dữ liệu & Trí tuệ Nhân tạo',
        },
        {
          email: 'student.an@gmail.com',
          fullName: 'Đặng Gia An',
          phoneNumber: '0945678901',
          role: 'STUDENT',
          status: 'ACTIVE',
          passwordHash: defaultPasswordHash,
          onboardingCompleted: true,
          bio: 'Sinh viên năm cuối ngành Công nghệ Thông tin',
        },
        {
          email: 'student.thu@gmail.com',
          fullName: 'Lê Minh Thư',
          phoneNumber: '0956789012',
          role: 'STUDENT',
          status: 'ACTIVE',
          passwordHash: defaultPasswordHash,
          onboardingCompleted: true,
          bio: 'Digital Marketer đang nâng cao kỹ năng Data Analytics',
        },
        {
          email: 'student.duy@gmail.com',
          fullName: 'Phạm Quốc Duy',
          phoneNumber: '0967890123',
          role: 'STUDENT',
          status: 'ACTIVE',
          passwordHash: defaultPasswordHash,
          onboardingCompleted: true,
          bio: 'Lập trình viên chuyển ngành sang AI Engineering',
        },
        {
          email: 'student.blocked@gmail.com',
          fullName: 'Vũ Đức Thành',
          phoneNumber: '0978901234',
          role: 'STUDENT',
          status: 'BLOCKED',
          passwordHash: defaultPasswordHash,
          onboardingCompleted: false,
          bio: 'Tài khoản vi phạm chính sách cộng đồng và bị tạm khóa',
        },
      ];

      for (const u of sampleUsers) {
        const exists = await User.findOne({ email: u.email });
        if (!exists) {
          await User.create(u);
        }
      }
      console.log('[UserManagement] Seeded sample users successfully');
    }
  } catch (err) {
    console.error('[UserManagement] Error seeding sample users:', err);
  }
};
