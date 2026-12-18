import { captureUI } from './capture';
import { expect } from '@playwright/test';
import { test, live, prepare } from '../real/session';

const email = 'student@example.test';
const password = 'Demo-only-123';
const rejection = live
  ? 'Mật khẩu không chính xác'
  : 'Email hoặc mật khẩu không chính xác';
const token = 'demo.payload.signature';
const cases = [
  [
    'AUTH-01',
    'Bỏ trống email',
    '',
    password,
    'missingEmail',
    'Email bắt buộc, không gửi yêu cầu đăng nhập',
  ],
  [
    'AUTH-02',
    'Email sai định dạng',
    'invalid',
    password,
    'invalidEmail',
    'Trình duyệt chặn email sai, không gửi yêu cầu',
  ],
  [
    'AUTH-03',
    'Bỏ trống mật khẩu',
    email,
    '',
    'missingPassword',
    'Mật khẩu bắt buộc, không gửi yêu cầu',
  ],
  [
    'AUTH-04',
    'API từ chối đăng nhập',
    email,
    live ? 'Wrong-only-123' : password,
    'denied',
    'Hiện lỗi từ API, ở lại /login và không lưu phiên',
  ],
  [
    'AUTH-05',
    'API chấp nhận đăng nhập',
    email,
    password,
    'success',
    'Chuyển về trang chủ và lưu phiên trong tab',
  ],
] as const;

for (const [id, title, input, secret, scenario, expected] of cases) {
  test(
    id + ' · ' + title,
    {
      annotation: [
        {
          type: 'Điều kiện',
          description:
            'Tab mới, chưa đăng nhập, ' + (live ? 'API thật' : 'API giả lập'),
        },
        {
          type: 'Dữ liệu',
          description:
            'Email ' +
            (input || '(trống)') +
            ', mật khẩu ' +
            (secret ? 'mẫu' : 'trống'),
        },
        { type: 'Mong đợi', description: expected },
      ],
    },
    async ({ page, browser }, info) => {
      let calls = 0;
      let matches = false;
      let loggedIn = false;
      const user = {
        id: 'demo',
        fullName: 'Demo',
        avatarUrl: '/favicon.svg',
        email,
        role: 'STUDENT',
        onboardingCompleted: true,
      };
      if (live) {
        await prepare(page, id, 'GUEST');
        page.on('request', (req) => {
          if (new URL(req.url()).pathname !== '/api/auth/login') return;
          calls++;
          const body = req.postDataJSON();
          matches =
            req.method() === 'POST' &&
            body.email === input &&
            body.password === secret;
        });
      } else
        await page.route('**/*', async (route) => {
          const url = new URL(route.request().url());
          if (
            url.origin === 'https://fonts.googleapis.com' ||
            url.origin === 'https://fonts.gstatic.com'
          ) {
            return route.continue();
          }
          if (url.origin !== info.project.use.baseURL) return route.abort();
          if (!url.pathname.startsWith('/api/')) return route.continue();
          if (url.pathname === '/api/auth/login') {
            calls++;
            const body = route.request().postDataJSON();
            matches =
              route.request().method() === 'POST' &&
              body.email === input &&
              body.password === secret;
            loggedIn = scenario === 'success';
            return loggedIn
              ? route.fulfill({
                  json: { success: true, accessToken: token, user },
                })
              : route.fulfill({
                  status: 401,
                  json: { success: false, message: rejection },
                });
          }
          if (url.pathname === '/api/auth/me') {
            return route.fulfill({
              json: { success: loggedIn, user: loggedIn ? user : null },
            });
          }
          return route.fulfill({ json: { success: false, data: [] } });
        });
      const address = page.locator('form input[type=email]');
      const pass = page.locator('form input[type=password]');
      const session = () =>
        page.evaluate(() =>
          sessionStorage.getItem('purr_session_access_token'),
        );
      try {
        await test.step('Mở trang đăng nhập', async () => {
          await page.goto('/login');
          await expect(address).toBeVisible();
        });
        await test.step('Nhập dữ liệu và bấm Đăng nhập', async () => {
          await address.fill(input);
          await pass.fill(secret);
          await page
            .locator('form')
            .filter({ has: page.locator('input[type=password]') })
            .locator('button[type=submit]')
            .click();
        });
        await test.step(expected, async () => {
          if (scenario === 'success') {
            await expect(page).toHaveURL('/');
            if (live)
              await expect(
                page.getByText('Playwright cơ bản', { exact: true }).first(),
              ).toBeVisible();
            if (live)
              expect(await session()).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
            else expect(await session()).toBe(token);
          } else {
            if (scenario === 'denied')
              await expect(
                page.getByText(rejection, { exact: true }),
              ).toBeVisible();
            else {
              const field = scenario === 'missingPassword' ? pass : address;
              await expect(field).toBeFocused();
              expect(
                await field.evaluate((el: HTMLInputElement) =>
                  el.validity.typeMismatch
                    ? 'format'
                    : el.validity.valueMissing
                      ? 'required'
                      : 'valid',
                ),
              ).toBe(scenario === 'invalidEmail' ? 'format' : 'required');
            }
            await expect(page).toHaveURL('/login');
            expect(await session()).toBeNull();
          }
          const submits = scenario === 'success' || scenario === 'denied';
          expect(calls).toBe(submits ? 1 : 0);
          if (submits) expect(matches).toBe(true);
        });
      } finally {
        if (!page.isClosed()) {
          const actual = await page.evaluate(() => ({
            path: location.pathname,
            invalidFields: Array.from(
              document.querySelectorAll<HTMLInputElement>('input:invalid'),
              (el) => [el.type, el.validationMessage],
            ),
            message: document.querySelector('.auth-alert')?.textContent,
            hasSession: Boolean(
              sessionStorage.getItem('purr_session_access_token'),
            ),
          }));
          await info.attach('Kết quả thực tế', {
            body: JSON.stringify(
              {
                id,
                expected,
                ...actual,
                loginRequests: calls,
                browser: browser.version(),
                time: new Date().toISOString(),
              },
              null,
              2,
            ),
            contentType: 'text/plain',
          });
          await captureUI(page, info);
        }
      }
    },
  );
}
