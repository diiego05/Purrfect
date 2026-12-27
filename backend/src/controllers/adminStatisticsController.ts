import { Response } from 'express';

import { AuthRequest } from '../middlewares/auth';

import * as adminStatisticsService from '../services/adminStatisticsService';
import { ServiceError } from '../utils/ServiceError';
export {
  AIDailyStabilityItem,
  AIStabilityLogItem,
  MonthlyInstructorPoint,
  MonthlyRevenuePoint,
} from '../services/adminStatisticsService';

/**
 * GET /api/v1/admin/statistics
 * Lấy toàn bộ dữ liệu thống kê tổng thể cho Admin Dashboard:
 * - Doanh thu theo tháng (kèm sơ đồ đường tăng/giảm)
 * - Tăng giảm số lượng giảng viên
 * - Chỉ số giám sát & độ ổn định của AI gợi ý khóa học
 */
export const getAdminStatistics = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await adminStatisticsService.getAdminStatistics(req.query);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[AdminStatistics] getAdminStatistics error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy dữ liệu thống kê quản trị viên',
    });
  }
};
