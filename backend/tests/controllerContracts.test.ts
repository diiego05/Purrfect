import type { Request, Response } from 'express';
import { afterEach, expect, it, vi } from 'vitest';
import { login } from '../src/controllers/authController';
import * as authService from '../src/services/authService';
import { sendCourseAnnouncement } from '../src/controllers/instructorNotificationController';
import * as announcements from '../src/services/instructorNotificationService';

function response() {
  const result = {
    status: vi.fn().mockReturnThis(),
    cookie: vi.fn(),
    json: vi.fn(),
  };
  return { result, expressResponse: result as unknown as Response };
}

afterEach(() => vi.restoreAllMocks());

it('preserves the login validation response before querying the database', async () => {
  const { result, expressResponse } = response();
  await login({ body: {} } as Request, expressResponse);
  expect(result.status).toHaveBeenCalledWith(400);
  expect(result.json).toHaveBeenCalledWith({
    success: false,
    message: 'Vui lòng điền đầy đủ email và mật khẩu',
  });
  expect(result.cookie).not.toHaveBeenCalled();
});

it('sets both session cookies and returns the login payload', async () => {
  const value = {
    success: true,
    token: 'access',
    accessToken: 'access',
    refreshToken: 'refresh',
  } as Awaited<ReturnType<typeof authService.login>>;
  vi.spyOn(authService, 'login').mockResolvedValue(value);
  const { result, expressResponse } = response();
  await login(
    { body: { email: 'sample@example.test', password: 'test' } } as Request,
    expressResponse,
  );
  expect(result.status).toHaveBeenCalledWith(200);
  expect(result.cookie).toHaveBeenCalledWith(
    'accessToken',
    'access',
    expect.any(Object),
  );
  expect(result.cookie).toHaveBeenCalledWith(
    'refreshToken',
    'refresh',
    expect.any(Object),
  );
  expect(result.json).toHaveBeenCalledWith(value);
});

it.each([
  [0, 200],
  [2, 201],
])(
  'keeps the announcement status for %i recipients',
  async (recipientCount, status) => {
    const value = { success: true, recipientCount, message: 'ok' };
    vi.spyOn(announcements, 'sendCourseAnnouncement').mockResolvedValue(value);
    const { result, expressResponse } = response();
    await sendCourseAnnouncement({ body: {} } as Request, expressResponse);
    expect(result.status).toHaveBeenCalledWith(status);
    expect(result.json).toHaveBeenCalledWith(value);
  },
);
