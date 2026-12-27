import type { Response } from 'express';

export function reportUnsupportedTransaction(error: unknown, res: Response) {
  if (
    !(error instanceof Error) ||
    !('code' in error) ||
    error.code !== 20 ||
    !error.message.includes('Transaction numbers are only allowed')
  )
    return false;

  console.error('[Checkout] MongoDB requires a replica set or mongos.');
  res.status(503).json({
    success: false,
    message:
      process.env.NODE_ENV === 'production'
        ? 'Thanh toán tạm thời không khả dụng. Vui lòng thử lại sau.'
        : 'MongoDB đang chạy độc lập. Hãy bật replica set để thanh toán.',
  });
  return true;
}
