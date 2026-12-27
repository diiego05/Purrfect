import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth';
import * as withdrawalService from '../services/withdrawalService';
import { ServiceError } from '../utils/ServiceError';

export const getInstructorBalance = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await withdrawalService.getInstructorBalance(req.user?._id);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi lấy số dư giảng viên:', error);
    res
      .status(500)
      .json({ message: 'Lỗi server khi tính toán số dư giảng viên.' });
  }
};

export const createWithdrawalRequest = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await withdrawalService.createWithdrawalRequest(
      req.user?._id,
      req.body,
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi gửi yêu cầu rút tiền:', error);
    res.status(500).json({ message: 'Lỗi server khi tạo yêu cầu rút tiền.' });
  }
};

export const getAdminWithdrawals = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await withdrawalService.getAdminWithdrawals(req.query);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi lấy danh sách rút tiền Admin:', error);
    res.status(500).json({ message: 'Lỗi server khi lấy danh sách rút tiền.' });
  }
};

export const processAdminWithdrawal = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await withdrawalService.processAdminWithdrawal(
      req.user?._id,
      req.body,
      req.params.id,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi xử lý duyệt rút tiền:', error);
    res.status(500).json({ message: 'Lỗi server khi xét duyệt rút tiền.' });
  }
};
