import { Request, Response } from 'express';

import * as cartService from '../services/cartService';
import { ServiceError } from '../utils/ServiceError';

type AuthRequest = Request & { user?: { id: string } };

/**
 * GET /api/cart
 * Lấy toàn bộ danh sách khóa học trong giỏ hàng của học viên
 */
export const getCart = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await cartService.getCart(req.user);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi lấy thông tin giỏ hàng.' });
  }
};

/**
 * POST /api/cart/add
 * Thêm một khóa học vào giỏ hàng
 */
export const addToCart = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await cartService.addToCart(req.user, req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi thêm vào giỏ hàng.' });
  }
};

/**
 * DELETE /api/cart/remove/:courseId
 * Xóa một khóa học khỏi giỏ hàng
 */
export const removeFromCart = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await cartService.removeFromCart(req.user, req.params);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi xóa khỏi giỏ hàng.' });
  }
};

/**
 * DELETE /api/cart/clear
 * Xóa sạch toàn bộ giỏ hàng
 */
export const clearCart = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await cartService.clearCart(req.user);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi xóa sạch giỏ hàng.' });
  }
};
