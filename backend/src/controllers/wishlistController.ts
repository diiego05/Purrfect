import { Request, Response } from 'express';

import * as wishlistService from '../services/wishlistService';
import { ServiceError } from '../utils/ServiceError';

type AuthRequest = Request & { user?: { id: string } };

/**
 * GET /api/wishlist
 * Lấy toàn bộ danh sách khóa học yêu thích của học viên
 */
export const getWishlist = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await wishlistService.getWishlist(req.user);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res
      .status(500)
      .json({ message: 'Lỗi server khi lấy danh sách yêu thích.' });
  }
};

/**
 * POST /api/wishlist/toggle
 * Bật/tắt lưu khóa học vào danh sách yêu thích
 */
export const toggleWishlist = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await wishlistService.toggleWishlist(req.user, req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res
      .status(500)
      .json({ message: 'Lỗi server khi cập nhật danh sách yêu thích.' });
  }
};

/**
 * GET /api/wishlist/check/:courseId
 * Kiểm tra xem một khóa học đã được học viên yêu thích chưa
 */
export const checkWishlistStatus = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await wishlistService.checkWishlistStatus(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.json({ isWishlisted: false });
  }
};
