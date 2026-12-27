import { Response } from 'express';

import { AuthRequest } from '../middlewares/auth';

import * as userService from '../services/userService';
import { ServiceError } from '../utils/ServiceError';

export { seedDefaultUsersIfEmpty } from '../services/userService';

/**
 * GET /api/users
 * Lấy danh sách tất cả tài khoản người dùng kèm bộ lọc và thống kê
 */
export const getAllUsers = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await userService.getAllUsers(req.query);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[UserManagement] Error getting users:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy danh sách người dùng',
    });
  }
};

/**
 * PATCH /api/users/:id/status
 * Khóa hoặc mở khóa tài khoản người dùng
 */
export const toggleUserStatus = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await userService.toggleUserStatus(
      req.user,
      req.params,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[UserManagement] Error updating status:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi cập nhật trạng thái người dùng',
    });
  }
};

/**
 * PATCH /api/users/:id/role
 * Thay đổi vai trò quyền hạn của người dùng (STUDENT, INSTRUCTOR, ADMIN)
 */
export const updateUserRole = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await userService.updateUserRole(
      req.user,
      req.params,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[UserManagement] Error updating role:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi cập nhật vai trò người dùng',
    });
  }
};

/**
 * PATCH /api/users/:id/points
 * [Admin] Điều chỉnh điểm PurrPoint của người dùng
 */
export const updateUserPoints = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await userService.updateUserPoints(req.params, req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[UserManagement] Error updating points:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi cập nhật điểm người dùng',
    });
  }
};

/**
 * POST /api/users
 * Thêm người dùng mới vào hệ thống
 */
export const createUser = async (
  _req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await userService.createUser(_req.body);
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[UserManagement] Error creating user:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi tạo tài khoản người dùng',
    });
  }
};

/**
 * DELETE /api/users/:id
 * Xóa tài khoản người dùng
 */
export const deleteUser = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await userService.deleteUser(req.user, req.params);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[UserManagement] Error deleting user:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi xóa người dùng',
    });
  }
};
