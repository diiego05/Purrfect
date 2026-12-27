import { Request, Response } from 'express';

import { AuthRequest } from '../middlewares/auth';
import * as couponService from '../services/couponService';
import { ServiceError } from '../utils/ServiceError';

type LegacyAuthRequest = Request & { user?: { id: string } };

// GET /api/coupons - [Admin] get all coupons with optional filter
export const getAllCoupons = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await couponService.getAllCoupons(req.query);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res
      .status(500)
      .json({ message: 'Lỗi server khi lấy danh sách mã giảm giá.' });
  }
};

// GET /api/coupons/:id - [Admin] get coupon by id
export const getCouponById = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await couponService.getCouponById(req.params);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res
      .status(500)
      .json({ message: 'Lỗi server khi lấy chi tiết mã giảm giá.' });
  }
};

// POST /api/coupons - [Admin] create coupon
export const createCoupon = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await couponService.createCoupon(req.user, req.body, req.ip);
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi tạo mã giảm giá.' });
  }
};

// PUT /api/coupons/:id - [Admin] update coupon
export const updateCoupon = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await couponService.updateCoupon(
      req.user,
      req.params,
      req.body,
      req.ip,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi cập nhật mã giảm giá.' });
  }
};

// DELETE /api/coupons/:id - [Admin] delete coupon
export const deleteCoupon = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await couponService.deleteCoupon(
      req.user,
      req.params,
      req.ip,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi xóa mã giảm giá.' });
  }
};

// PATCH /api/coupons/:id/toggle - [Admin] toggle active status
export const toggleCouponStatus = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await couponService.toggleCouponStatus(
      req.user,
      req.params,
      req.ip,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res
      .status(500)
      .json({ message: 'Lỗi server khi đổi trạng thái mã giảm giá.' });
  }
};

// POST /api/coupons/validate - validate and calculate discount
export const validateCoupon = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await couponService.validateCoupon(req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res
      .status(500)
      .json({ valid: false, message: 'Lỗi server khi kiểm tra mã giảm giá.' });
  }
};

// GET /api/coupons/instructor/course/:courseId - Get all coupons of a course for instructor
export const getInstructorCourseCoupons = async (
  req: LegacyAuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await couponService.getInstructorCourseCoupons(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({
      message: 'Lỗi server khi lấy danh sách mã giảm giá của khóa học.',
    });
  }
};

// POST /api/coupons/instructor/course/:courseId - Create a 10% coupon for instructor's course (max 5)
export const createInstructorCourseCoupon = async (
  req: LegacyAuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await couponService.createInstructorCourseCoupon(
      req.user,
      req.params,
      req.body,
    );
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof ServiceError) {
      res.status(err.status).json(err.details);
      return;
    }
    res.status(500).json({
      message: 'Lỗi server khi tạo mã giảm giá cho khóa học.',
      error: err instanceof Error ? err.message : String(err),
    });
  }
};

// DELETE /api/coupons/instructor/:id - Delete instructor's course coupon
export const deleteInstructorCoupon = async (
  req: LegacyAuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await couponService.deleteInstructorCoupon(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi xóa mã giảm giá.' });
  }
};
