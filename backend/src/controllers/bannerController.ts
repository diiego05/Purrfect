import { Request, Response } from 'express';

import * as bannerService from '../services/bannerService';
import { ServiceError } from '../utils/ServiceError';

type AuthRequest = Request & { user?: { id: string } };

// GET /api/banners - public active banners sorted by orderIndex
export const getActiveBanners = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await bannerService.getActiveBanners();
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi lấy danh sách banner.' });
  }
};

// GET /api/banners/all - [Admin] all banners
export const getAllBanners = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await bannerService.getAllBanners();
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi lấy danh sách banner.' });
  }
};

// POST /api/banners - [Admin] create banner
export const createBanner = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await bannerService.createBanner(req.user, req.body, req.ip);
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi tạo banner.' });
  }
};

// PUT /api/banners/:id - [Admin] update banner
export const updateBanner = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await bannerService.updateBanner(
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
    res.status(500).json({ message: 'Lỗi server khi cập nhật banner.' });
  }
};

// DELETE /api/banners/:id - [Admin] delete banner
export const deleteBanner = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await bannerService.deleteBanner(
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
    res.status(500).json({ message: 'Lỗi server khi xóa banner.' });
  }
};

// PATCH /api/banners/:id/toggle - [Admin] toggle isActive
export const toggleBanner = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await bannerService.toggleBanner(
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
      .json({ message: 'Lỗi server khi thay đổi trạng thái banner.' });
  }
};

// PATCH /api/banners/reorder - [Admin] reorder banners
export const reorderBanners = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await bannerService.reorderBanners(req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi sắp xếp banner.' });
  }
};
