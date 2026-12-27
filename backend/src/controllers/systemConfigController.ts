import { Request, Response } from 'express';

import * as systemConfigService from '../services/systemConfigService';
import { ServiceError } from '../utils/ServiceError';

export { seedDefaultConfigs } from '../services/systemConfigService';

// GET /api/system-configs/public - public accessible configs
export const getPublicConfigs = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await systemConfigService.getPublicConfigs();
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi lấy cấu hình công khai.' });
  }
};

// GET /api/system-configs - [Admin] all configs
export const getAllConfigs = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await systemConfigService.getAllConfigs();
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi lấy danh sách cấu hình.' });
  }
};

// PUT /api/system-configs - [Admin] batch update configs
export const updateConfigs = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await systemConfigService.updateConfigs(
      (req as Request & { user?: { id: string } }).user?.id,
      req.body,
      req.ip,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi lưu cấu hình.' });
  }
};

// POST /api/system-configs/reset - [Admin] reset to defaults
export const resetToDefaults = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await systemConfigService.resetToDefaults(
      (req as Request & { user?: { id: string } }).user?.id,
      req.ip,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi khôi phục cấu hình.' });
  }
};
