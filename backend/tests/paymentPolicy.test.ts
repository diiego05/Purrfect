import { it, expect, vi, afterEach } from 'vitest';
import { allowedBrowserOrigin } from '../src/config/origins';
import { directCheckout, vnpayReturn } from '../src/services/paymentService';
afterEach(() => {
  vi.unstubAllEnvs();
});
it('requires a signed return before reading orders', async () => {
  await expect(vnpayReturn({})).rejects.toMatchObject({ status: 400 });
});
it('limits production callers and simulated payments', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('CLIENT_URL', 'https://learn.example.test');
  vi.stubEnv('CORS_ALLOWED_ORIGINS', '');
  expect(allowedBrowserOrigin('https://learn.example.test')).toBe(true);
  expect(allowedBrowserOrigin('https://other.vercel.app')).toBe(false);
  for (const paymentMethod of ['DIRECT', 'MOCK', 'BANK_TRANSFER'])
    await expect(
      directCheckout('student', { courseId: 'example', paymentMethod }),
    ).rejects.toMatchObject({ status: 403 });
});
