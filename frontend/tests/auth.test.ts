import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  authApi,
  authFetch,
  clearTokens,
  getAccessToken,
  setTokens,
} from '../src/services/authApi';

const request = vi.fn();
beforeEach(() => {
  vi.stubGlobal('window', { location: { origin: 'https://app.test' } });
  vi.stubGlobal('fetch', request.mockReset());
  vi.stubGlobal('sessionStorage', { setItem: vi.fn(), removeItem: vi.fn() });
});
afterEach(() => {
  clearTokens();
  vi.unstubAllGlobals();
});

it.each([
  'https://other.test/api/me',
  '//other.test/api/me',
  '/api/../private',
  '/api/a%2Fb',
])('rejects %s before sending credentials', async (url) => {
  await expect(authFetch(url)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});
it('restores a cookie session without a URL token', async () => {
  request.mockResolvedValueOnce(
    Response.json({ success: true, user: { id: 'a' } }),
  );
  expect((await authApi.getMe()).user).toEqual({ id: 'a' });
  expect(request.mock.calls[0][1].credentials).toBe('include');
  expect(request.mock.calls[0][1].headers.has('Authorization')).toBe(false);
});
it('clears login state even when logout is offline', async () => {
  request.mockResolvedValueOnce(
    Response.json({ success: true, accessToken: 'login.jwt.sig' }),
  );
  await authApi.login('a@example.test', 'example');
  expect(getAccessToken()).toBe('login.jwt.sig');
  request.mockRejectedValueOnce(new Error('Offline'));
  await expect(authApi.logout()).rejects.toThrow('Offline');
  expect(getAccessToken()).toBeNull();
});
it('submits the OTP and supports the token alias', async () => {
  request.mockResolvedValueOnce(
    Response.json({ success: true, token: 'register.jwt.sig' }),
  );
  await authApi.register({
    email: 'a@example.test',
    fullName: 'Test',
    password: 'example',
    otp: '123456',
  });
  expect(JSON.parse(request.mock.calls[0][1].body).otpCode).toBe('123456');
  expect(getAccessToken()).toBe('register.jwt.sig');
});
it('keeps the browser generated multipart boundary', async () => {
  request.mockResolvedValueOnce(Response.json({ success: true }));
  await authApi.uploadAvatar(new File(['img'], 'a.png'));
  expect(request.mock.calls[0][1].headers.has('Content-Type')).toBe(false);
});
it('rejects invalid storage values', () => {
  expect(() => setTokens('bad')).toThrow();
  expect(sessionStorage.setItem).not.toHaveBeenCalled();
  expect(getAccessToken()).toBeNull();
});
it('retries the same API with a refreshed token', async () => {
  request
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(
      Response.json({ success: true, accessToken: 'new.jwt.sig' }),
    )
    .mockResolvedValueOnce(new Response('ok'));
  setTokens('old.jwt.sig');
  expect(await (await authFetch('/api/auth/me')).text()).toBe('ok');
  expect(request.mock.calls[2][0].href).toBe('https://app.test/api/auth/me');
  expect(request.mock.calls[2][1].headers.get('Authorization')).toBe(
    'Bearer new.jwt.sig',
  );
  expect(sessionStorage.setItem).toHaveBeenCalledWith(
    'purr_session_access_token',
    'new.jwt.sig',
  );
});
it('clears an expired session when refresh fails', async () => {
  setTokens('old.jwt.sig');
  request
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockRejectedValueOnce(new Error());
  expect((await authFetch('/api/auth/me')).status).toBe(401);
  expect(getAccessToken()).toBeNull();
});
it('clears tokens when refresh returns unsuccessful JSON', async () => {
  setTokens('old.jwt.sig');
  request
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ success: false }, { status: 401 }));
  expect((await authFetch('/api/auth/me')).status).toBe(401);
  expect(getAccessToken()).toBeNull();
});
it('handles storage errors gracefully when setting and clearing tokens', () => {
  vi.stubGlobal('sessionStorage', {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  });
  vi.stubGlobal('localStorage', {
    removeItem: () => {
      throw new Error('blocked');
    },
  });
  setTokens('valid.jwt.sig');
  expect(getAccessToken()).toBe('valid.jwt.sig');
  clearTokens();
  expect(getAccessToken()).toBeNull();
});
it('calls all remaining authApi endpoints', async () => {
  request.mockImplementation(async () => Response.json({ success: true }));
  expect((await authApi.checkEmail('a@example.test')).success).toBe(true);
  expect((await authApi.resendRegisterOtp('a@example.test')).success).toBe(
    true,
  );
  expect(
    (await authApi.verifyRegisterOtp('a@example.test', '123456')).success,
  ).toBe(true);
  expect((await authApi.forgotPassword('a@example.test')).success).toBe(true);
  expect((await authApi.verifyOtp('a@example.test', '123456')).success).toBe(
    true,
  );
  expect(
    (await authApi.resetPassword('a@example.test', '123456', 'newpass'))
      .success,
  ).toBe(true);
  expect(
    (await authApi.setGooglePassword('a@example.test', 'newpass')).success,
  ).toBe(true);
  expect((await authApi.getGoogleAuthUrl()).success).toBe(true);
  expect((await authApi.updateProfile({ fullName: 'Test User' })).success).toBe(
    true,
  );

  request.mockResolvedValueOnce(
    Response.json({ success: false, message: 'Bad credentials' }),
  );
  expect((await authApi.login('a@example.test', 'wrong')).success).toBe(false);
  expect(getAccessToken()).toBeNull();

  request.mockResolvedValueOnce(
    Response.json({ success: true, accessToken: 'otp.jwt.sig' }),
  );
  await authApi.register({
    email: 'a@example.test',
    fullName: 'Test',
    password: 'example',
    otpCode: '654321',
  });
  expect(getAccessToken()).toBe('otp.jwt.sig');

  request.mockResolvedValueOnce(Response.json({ success: false }));
  expect(
    (
      await authApi.register({
        email: 'a@example.test',
        fullName: 'Test',
        password: 'example',
      })
    ).success,
  ).toBe(false);
});
