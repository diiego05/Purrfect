import { Request, Response } from 'express';
type AuthRequest = Request & { user?: { id: string } };
import { cartCallback } from './cartCheckout';
import * as paymentService from '../services/paymentService';
import { ServiceError } from '../utils/ServiceError';
import { reportUnsupportedTransaction } from './paymentAvailability';

export const createPaymentUrl = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await paymentService.createPaymentUrl(
      req.user?.id,
      req.body,
      (req.headers['x-forwarded-for'] as string)?.split(',')[0] ||
        req.socket.remoteAddress ||
        '127.0.0.1',
      (req.headers.origin as string) || (req.headers.referer as string),
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    if (reportUnsupportedTransaction(error, res)) return;
    console.error('Lỗi khi tạo URL thanh toán VNPay:', error);
    res
      .status(500)
      .json({ message: 'Lỗi server khi khởi tạo thanh toán VNPAY.' });
  }
};

export const directCheckout = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await paymentService.directCheckout(req.user?.id, req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    if (reportUnsupportedTransaction(error, res)) return;
    console.error('Lỗi khi thanh toán trực tiếp:', error);
    res
      .status(500)
      .json({ message: 'Lỗi server khi hoàn tất thanh toán khóa học.' });
  }
};

export const vnpayReturn = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const queryParams = req.query as Record<string, string>;
    if (queryParams.vnp_TxnRef?.startsWith('CART')) {
      await cartCallback(queryParams, res, false);
      return;
    }

    const result = await paymentService.vnpayReturn(queryParams);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi xử lý VNPAY Return:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi server khi xác thực kết quả thanh toán.',
    });
  }
};

export const vnpayIpn = async (req: Request, res: Response): Promise<void> => {
  try {
    const queryParams = req.query as Record<string, string>;
    if (queryParams.vnp_TxnRef?.startsWith('CART')) {
      await cartCallback(queryParams, res, true);
      return;
    }

    const result = await paymentService.vnpayIpn(queryParams);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi xử lý VNPAY IPN:', error);
    res.status(200).json({ RspCode: '99', Message: 'Unknown error' });
  }
};

export const checkEnrollment = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await paymentService.checkEnrollment(
      req.user?.id,
      req.params.courseId,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.json({ isEnrolled: false });
  }
};

export const getMyOrders = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await paymentService.getMyOrders(req.user?.id);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({ message: 'Lỗi server khi lấy lịch sử đơn hàng.' });
  }
};

export const getGatewayOrderInfo = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await paymentService.getGatewayOrderInfo(
      req.params.orderCode,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi lấy thông tin đơn hàng gateway:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi server khi lấy thông tin đơn hàng.',
    });
  }
};

export const completeGatewayPayment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await paymentService.completeGatewayPayment(req.body);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi hoàn tất thanh toán qua cổng VNPAY:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi server khi hoàn tất thanh toán VNPAY.',
    });
  }
};
