import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth';
import * as refundService from '../services/refundService';
import { ServiceError } from '../utils/ServiceError';

export const checkEligibility = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await refundService.checkEligibility(
      req.user?._id,
      String(req.params.orderId || ''),
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi kiểm tra điều kiện hoàn tiền:', error);
    res.status(500).json({
      success: false,
      isEligible: false,
      errorMessage: 'Lỗi server khi kiểm tra điều kiện hoàn tiền.',
    });
  }
};

export const createRefundRequest = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await refundService.createRefundRequest(
      req.user?._id,
      req.user?.fullName || req.user?.email || 'Học viên',
      req.body,
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi gửi yêu cầu hoàn tiền:', error);
    res.status(500).json({ message: 'Lỗi server khi tạo yêu cầu hoàn tiền.' });
  }
};

export const cancelRefundRequest = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await refundService.cancelRefundRequest(
      req.user?._id,
      req.user?.fullName || req.user?.email || 'Học viên',
      req.params.id,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi hủy yêu cầu hoàn tiền:', error);
    res.status(500).json({ message: 'Lỗi server khi hủy yêu cầu hoàn tiền.' });
  }
};

export const getMyRefundRequests = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await refundService.getMyRefundRequests(req.user?._id);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi lấy danh sách hoàn tiền:', error);
    res
      .status(500)
      .json({ message: 'Lỗi server khi lấy danh sách yêu cầu hoàn tiền.' });
  }
};

export const getAdminRefundRequests = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await refundService.getAdminRefundRequests(req.query);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi lấy danh sách hoàn tiền Admin:', error);
    res
      .status(500)
      .json({ message: 'Lỗi server khi lấy danh sách yêu cầu hoàn tiền.' });
  }
};

export const processAdminRefund = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await refundService.processAdminRefund(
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
    console.error('Lỗi khi xử lý duyệt hoàn tiền Admin:', error);
    res.status(500).json({ message: 'Lỗi server khi xét duyệt hoàn tiền.' });
  }
};

export const getInstructorRefundRequests = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await refundService.getInstructorRefundRequests(
      req.user?._id,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi lấy danh sách hoàn tiền của giảng viên:', error);
    res
      .status(500)
      .json({ message: 'Lỗi server khi tải dữ liệu hoàn tiền giảng viên.' });
  }
};
