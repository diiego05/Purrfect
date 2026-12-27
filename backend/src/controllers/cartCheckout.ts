import { Request, Response } from 'express';
import { reportUnsupportedTransaction } from './paymentAvailability';
import { ServiceError } from '../utils/ServiceError';
import {
  CheckoutError,
  checkoutCart,
  confirmCartPayment,
} from '../services/cartCheckoutService';

export async function cartCheckout(
  req: Request & { user?: { id: string } },
  res: Response,
) {
  try {
    const result = await checkoutCart(
      req.user!.id,
      req.body,
      req.path.endsWith('/quote'),
      req.socket.remoteAddress || '127.0.0.1',
    );
    res.json(result);
  } catch (e) {
    if (e instanceof ServiceError) {
      res.status(e.status).json(e.details);
      return;
    }
    if (reportUnsupportedTransaction(e, res)) return;
    res.status(e instanceof CheckoutError ? 400 : 500).json({
      success: false,
      message:
        e instanceof CheckoutError
          ? e.message
          : 'Không thể xử lý thanh toán giỏ hàng.',
    });
    if (!(e instanceof CheckoutError)) console.error(e);
  }
}

export async function cartCallback(
  params: Record<string, string>,
  res: Response,
  ipn: boolean,
) {
  const { code, message, order } = await confirmCartPayment(params);
  if (ipn) res.status(200).json({ RspCode: code, Message: message });
  else
    res.status(code === '00' ? 200 : 400).json({
      success: code === '00' && order?.status === 'PAID',
      message,
      order,
    });
}
