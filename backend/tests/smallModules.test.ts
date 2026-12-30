import crypto from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCreateClient = vi.fn();
vi.mock('redis', () => ({
  createClient: (...args: unknown[]) => mockCreateClient(...args),
}));

const mockCreateTransport = vi.fn();
vi.mock('nodemailer', () => ({
  default: {
    createTransport: (...args: unknown[]) => mockCreateTransport(...args),
  },
}));

const mockCheckoutCart = vi.fn();
const mockConfirmCartPayment = vi.fn();
vi.mock('../src/services/cartCheckoutService', () => ({
  CheckoutError: class CheckoutError extends Error {},
  checkoutCart: (...args: unknown[]) => mockCheckoutCart(...args),
  confirmCartPayment: (...args: unknown[]) => mockConfirmCartPayment(...args),
}));

import { allowedBrowserOrigin } from '../src/config/origins';
import {
  deleteRedisKey,
  getRedisJson,
  setRedisJson,
} from '../src/config/redis';
import { cartCallback, cartCheckout } from '../src/controllers/cartCheckout';
import { reportUnsupportedTransaction } from '../src/controllers/paymentAvailability';
import { CheckoutError } from '../src/services/cartCheckoutService';
import { sendOtpEmail, verifyMailerConnection } from '../src/utils/mailer';
import { ServiceError } from '../src/utils/ServiceError';
import {
  buildQueryString,
  createVNPayPaymentUrl,
  formatVNPayDate,
  getVNPayResponseMessage,
  normalizePriceVND,
  sortObject,
  verifyVNPaySignature,
  vnpayAmountError,
} from '../src/utils/vnpay';

const origEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  process.env = { ...origEnv };
});

afterEach(() => {
  process.env = { ...origEnv };
});

function mockRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status: vi.fn(function (this: { statusCode: number }, code: number) {
      this.statusCode = code;
      return this;
    }),
    json: vi.fn(function (this: { body: unknown }, payload: unknown) {
      this.body = payload;
      return this;
    }),
  };
  return res;
}

describe('config/origins', () => {
  it('allows undefined origin, configured origins, and dev localhost', () => {
    expect(allowedBrowserOrigin(undefined)).toBe(true);
    process.env.CLIENT_URL = 'https://app.example.com';
    process.env.CORS_ALLOWED_ORIGINS = 'https://admin.example.com, not-a-url';
    process.env.NODE_ENV = 'production';
    expect(allowedBrowserOrigin('https://app.example.com')).toBe(true);
    expect(allowedBrowserOrigin('https://admin.example.com')).toBe(true);
    expect(allowedBrowserOrigin('https://evil.example.com')).toBe(false);
    expect(allowedBrowserOrigin('null')).toBe(false);
    process.env.NODE_ENV = 'development';
    expect(allowedBrowserOrigin('http://localhost:5173')).toBe(true);
  });
});

describe('config/redis', () => {
  it('returns null / no-ops when REDIS_URL is missing', async () => {
    delete process.env.REDIS_URL;
    expect(await getRedisJson('k')).toBeNull();
    await expect(setRedisJson('k', { a: 1 }, 60)).resolves.toBeUndefined();
    await expect(deleteRedisKey('k')).resolves.toBeUndefined();
  });

  it('handles connection failure and then succeeds with get/set/del', async () => {
    process.env.REDIS_URL = 'redis://localhost:6379';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    let onError: ((err: Error) => void) | undefined;
    const failingClient = {
      isOpen: false,
      on: vi.fn((_ev: string, cb: (err: Error) => void) => {
        onError = cb;
      }),
      connect: vi.fn().mockRejectedValue(new Error('conn refused')),
    };
    mockCreateClient.mockReturnValueOnce(failingClient);
    expect(await getRedisJson('k1')).toBeNull();
    onError?.(new Error('boom'));
    expect(warn).toHaveBeenCalled();

    const okClient = {
      isOpen: false,
      on: vi.fn(),
      connect: vi.fn().mockImplementation(async function (this: {
        isOpen: boolean;
      }) {
        this.isOpen = true;
      }),
      get: vi
        .fn()
        .mockResolvedValueOnce('{"ok":true}')
        .mockResolvedValueOnce(null),
      set: vi.fn().mockResolvedValue('OK'),
      del: vi.fn().mockResolvedValue(1),
    };
    mockCreateClient.mockReturnValueOnce(okClient);
    expect(await getRedisJson<{ ok: boolean }>('k2')).toEqual({ ok: true });
    expect(await getRedisJson('k3')).toBeNull();
    await setRedisJson('k2', { ok: true }, 120);
    expect(okClient.set).toHaveBeenCalledWith('k2', '{"ok":true}', { EX: 120 });
    await deleteRedisKey('k2');
    expect(okClient.del).toHaveBeenCalledWith('k2');

    okClient.get.mockRejectedValueOnce(new Error('read err'));
    okClient.set.mockRejectedValueOnce(new Error('write err'));
    okClient.del.mockRejectedValueOnce(new Error('del err'));
    expect(await getRedisJson('k4')).toBeNull();
    await setRedisJson('k4', 1, 1);
    await deleteRedisKey('k4');
    warn.mockRestore();
  });
});

describe('utils/mailer', () => {
  it('no-ops without credentials and sends REGISTER and FORGOT_PASSWORD emails', async () => {
    delete process.env.MAIL_USER;
    delete process.env.MAIL_PASS;
    await verifyMailerConnection();
    expect(await sendOtpEmail('u@test.com', '123456')).toBe(false);

    process.env.MAIL_USER = 'bot@test.com';
    process.env.MAIL_PASS = 'aaaa bbbb cccc dddd';
    process.env.MAIL_HOST = 'smtp.custom.local';
    process.env.MAIL_PORT = '587';
    process.env.MAIL_SECURE = 'false';
    const transporter = {
      verify: vi
        .fn()
        .mockResolvedValueOnce(true)
        .mockRejectedValueOnce(new Error('fail')),
      sendMail: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(new Error('send fail')),
    };
    mockCreateTransport.mockReturnValue(transporter);

    await verifyMailerConnection();
    expect(await sendOtpEmail('u@test.com', '111111', 'REGISTER')).toBe(true);
    expect(await sendOtpEmail('u@test.com', '222222', 'FORGOT_PASSWORD')).toBe(
      true,
    );
    expect(await sendOtpEmail('u@test.com', '333333', 'REGISTER')).toBe(false);

    process.env.MAIL_HOST = 'smtp.gmail.com';
    await verifyMailerConnection();
    expect(mockCreateTransport).toHaveBeenCalled();
  });
});

describe('utils/vnpay', () => {
  it('validates amounts, normalizes VND, formats date, sorts, and maps messages', () => {
    expect(vnpayAmountError(0)).toBeUndefined();
    expect(vnpayAmountError(5000)).toBeTruthy();
    expect(vnpayAmountError(10000)).toBeUndefined();

    expect(normalizePriceVND(null)).toBe(0);
    expect(normalizePriceVND(0)).toBe(0);
    expect(normalizePriceVND(50)).toBe(500000);
    expect(normalizePriceVND(199999.7)).toBe(200000);

    expect(formatVNPayDate(new Date('2026-01-02T03:04:05Z'))).toMatch(
      /^\d{14}$/,
    );
    expect(
      buildQueryString(sortObject({ b: 'hello world', a: 1, c: '' })),
    ).toBe('a=1&b=hello+world');
    expect(getVNPayResponseMessage('00')).toContain('thành công');
    expect(getVNPayResponseMessage('XX')).toContain('XX');
  });

  it('creates signed URLs and verifies signatures accurately', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.VNPAY_TMN_CODE;
    delete process.env.VNPAY_HASH_SECRET;
    expect(() =>
      createVNPayPaymentUrl({
        orderCode: 'ORD1',
        amount: 50000,
        orderInfo: 'Test #1',
        ipAddr: '127.0.0.1',
      }),
    ).toThrow();
    expect(verifyVNPaySignature({ vnp_SecureHash: 'a'.repeat(128) })).toBe(
      false,
    );

    process.env.NODE_ENV = 'test';
    process.env.VNPAY_TMN_CODE = 'TMN1';
    process.env.VNPAY_HASH_SECRET = 'SECRET123';
    const url = createVNPayPaymentUrl({
      orderCode: 'ORD1',
      amount: 50000,
      orderInfo: 'Test #1',
      ipAddr: '',
      bankCode: 'NCB',
    });
    const parsed = new URL(url);
    const params: Record<string, string> = {};
    parsed.searchParams.forEach((v, k) => {
      params[k] = v;
    });
    expect(verifyVNPaySignature(params)).toBe(true);
    expect(verifyVNPaySignature({ ...params, vnp_SecureHash: 'bad' })).toBe(
      false,
    );

    process.env.NODE_ENV = 'production';
    expect(verifyVNPaySignature({ ...params, vnp_TmnCode: 'OTHER' })).toBe(
      false,
    );
    const tampered = { ...params, vnp_Amount: '999' };
    expect(verifyVNPaySignature(tampered)).toBe(false);
    const sig = crypto
      .createHmac('sha512', 'SECRET123')
      .update(Buffer.from('vnp_Amount=100', 'utf-8'))
      .digest('hex');
    expect(
      verifyVNPaySignature({
        vnp_TmnCode: 'TMN1',
        vnp_Amount: '100',
        vnp_SecureHash: sig,
      }),
    ).toBe(false);
  });
});

describe('controllers/paymentAvailability and cartCheckout', () => {
  it('detects standalone MongoDB transaction error', () => {
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const res1 = mockRes();
    expect(
      reportUnsupportedTransaction(new Error('other'), res1 as never),
    ).toBe(false);

    const txErr = Object.assign(
      new Error('Transaction numbers are only allowed on a replica set member'),
      { code: 20 },
    );
    process.env.NODE_ENV = 'development';
    const res2 = mockRes();
    expect(reportUnsupportedTransaction(txErr, res2 as never)).toBe(true);
    expect(res2.statusCode).toBe(503);

    process.env.NODE_ENV = 'production';
    const res3 = mockRes();
    expect(reportUnsupportedTransaction(txErr, res3 as never)).toBe(true);
    expect(res3.statusCode).toBe(503);
    errSpy.mockRestore();
  });

  it('handles cartCheckout success, ServiceError, tx error, CheckoutError, and unexpected error', async () => {
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const req = {
      user: { id: 'u1' },
      body: { courseIds: ['c1'] },
      path: '/checkout/quote',
      socket: { remoteAddress: '10.0.0.1' },
    };

    mockCheckoutCart.mockResolvedValueOnce({ success: true, total: 100 });
    const r1 = mockRes();
    await cartCheckout(req as never, r1 as never);
    expect(r1.body).toEqual({ success: true, total: 100 });

    mockCheckoutCart.mockRejectedValueOnce(
      new ServiceError(409, { success: false, message: 'held' }),
    );
    const r2 = mockRes();
    await cartCheckout(req as never, r2 as never);
    expect(r2.statusCode).toBe(409);

    mockCheckoutCart.mockRejectedValueOnce(
      Object.assign(new Error('Transaction numbers are only allowed'), {
        code: 20,
      }),
    );
    const r3 = mockRes();
    await cartCheckout(req as never, r3 as never);
    expect(r3.statusCode).toBe(503);

    mockCheckoutCart.mockRejectedValueOnce(new CheckoutError('Empty cart'));
    const r4 = mockRes();
    await cartCheckout(req as never, r4 as never);
    expect(r4.statusCode).toBe(400);

    mockCheckoutCart.mockRejectedValueOnce(new Error('DB boom'));
    const r5 = mockRes();
    await cartCheckout({ ...req, socket: {} } as never, r5 as never);
    expect(r5.statusCode).toBe(500);
    errSpy.mockRestore();
  });

  it('handles cartCallback for both IPN and return URL', async () => {
    mockConfirmCartPayment.mockResolvedValueOnce({
      code: '00',
      message: 'ok',
      order: { status: 'PAID' },
    });
    const r1 = mockRes();
    await cartCallback({ a: '1' }, r1 as never, true);
    expect(r1.body).toEqual({ RspCode: '00', Message: 'ok' });

    mockConfirmCartPayment.mockResolvedValueOnce({
      code: '00',
      message: 'ok',
      order: { status: 'PAID' },
    });
    const r2 = mockRes();
    await cartCallback({ a: '1' }, r2 as never, false);
    expect(r2.statusCode).toBe(200);
    expect((r2.body as { success: boolean }).success).toBe(true);

    mockConfirmCartPayment.mockResolvedValueOnce({
      code: '97',
      message: 'bad sig',
      order: undefined,
    });
    const r3 = mockRes();
    await cartCallback({}, r3 as never, false);
    expect(r3.statusCode).toBe(400);
  });
});
