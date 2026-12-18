import { captureUI } from './capture';
import { expect, type Page } from '@playwright/test';
import {
  test,
  live,
  prepare,
  competingChange,
  setOutage,
} from '../real/session';

export const orderId = '123456789012345678901234';
export const requestId = '123456789012345678901235';
export const user = {
  id: '123456789012345678901236',
  fullName: 'Demo QA',
  email: 'demo@example.test',
  onboardingCompleted: true,
};
const course = {
  _id: '123456789012345678901237',
  title: 'Khóa QA',
  slug: 'qa',
};
export const bank = {
  bankName: 'QA Bank',
  bankAccount: '00123456',
  accountHolder: 'DEMO QA',
};
export const denied = live
  ? /đã bị khóa|đã được xử lý trước đó|đã báo cáo nội dung này rồi|không đủ để thực hiện|đang được xử lý|lỗi server/i
  : 'Máy chủ từ chối yêu cầu QA';
export const accepted = live
  ? /thành công|đã gửi|đã duyệt|đã từ chối|đã hủy|đã được/i
  : 'Đã tiếp nhận yêu cầu QA';
const paths = {
  withdraw: '/instructor/withdrawals',
  refund: '/purchase-history',
  admin: '/admin/refunds',
  courseReview: '/admin/courses',
  instructorReview: '/admin/instructor-applications',
  apply: '/instructor/apply',
  report: '/courses/qa',
};
type Options = {
  balance?: number;
  minimum?: number;
  status?: string;
  orderStatus?: string;
  manual?: boolean;
  ineligible?: string;
  failure?: number;
  offline?: boolean;
  hold?: boolean;
  application?: string;
};
type Call = { path: string; method: string; body: Record<string, unknown> };
type Scenario = {
  page: Page;
  calls: Call[];
  release: () => void;
  reads: string[];
};

export function scenario(
  area: keyof typeof paths,
  id: string,
  title: string,
  expected: string,
  options: Options,
  run: (context: Scenario) => Promise<void>,
) {
  const path = paths[area];
  const role = path.startsWith('/admin/')
    ? 'ADMIN'
    : area === 'withdraw'
      ? 'INSTRUCTOR'
      : 'STUDENT';
  test(
    id + ' · ' + title,
    {
      annotation: [
        {
          type: 'Điều kiện',
          description:
            role +
            (live ? ' · API thật · ' : ' · phiên mới · API giả lập · ') +
            path,
        },
        {
          type: 'Dữ liệu',
          description: JSON.stringify({
            ...options,
            ...(area === 'withdraw'
              ? {
                  balance: options.balance ?? 500000,
                  minimum: options.minimum ?? 200000,
                }
              : {}),
          }),
        },
        { type: 'Mong đợi', description: expected },
      ],
    },
    async ({ page, browser }, info) => {
      const calls: Call[] = [];
      const reads: string[] = [];
      const errors: string[] = [];
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let status = options.status ?? (area === 'admin' ? 'PENDING' : '');
      let amount = 250000;
      const order = {
        _id: orderId,
        orderCode: 'QA001',
        courseId: course,
        amount,
        originalAmount: amount,
        status: options.orderStatus ?? 'PAID',
        isManualEnrollment: options.manual ?? false,
        paymentMethod: 'VNPAY',
        createdAt: '2026-01-01',
        paidAt: '2026-01-01',
      };
      const profile = {
        ...user,
        role,
        _id: user.id,
        avatarUrl: '/favicon.svg',
      };
      page.on('pageerror', (e) => errors.push(e.message));
      const responses = live ? await prepare(page, id, role, options) : [];
      if (live && options.failure === 500)
        info.annotations.push({
          type: 'Điều kiện',
          description:
            'MongoDB thử nghiệm từ chối ghi đơn để kiểm tra phản hồi HTTP 500 thật.',
        });
      if (live) {
        await page.route('**/api/**', async (route) => {
          const req = route.request(),
            p = new URL(req.url()).pathname;
          if (req.method() === 'GET') reads.push(p);
          else if (
            /^\/api\/(withdrawals|refunds|v1\/instructor|v1\/moderation)\//.test(
              p,
            ) ||
            p.endsWith('/reject')
          ) {
            calls.push({
              path: p,
              method: req.method(),
              body: req.postData() ? req.postDataJSON() : {},
            });
            if (options.failure === 503)
              await setOutage(info.parallelIndex, true);
            else if (options.failure)
              await competingChange(id, options.failure, info.parallelIndex);
            if (options.hold) await gate;
            if (options.offline) await page.context().setOffline(true);
          }
          await route.continue();
        });
      } else await page.routeWebSocket('**/*', (socket) => socket.close());
      if (!live)
        await page.route('**/*', async (route) => {
          const req = route.request();
          const url = new URL(req.url());
          if (
            url.origin === 'https://fonts.googleapis.com' ||
            url.origin === 'https://fonts.gstatic.com'
          ) {
            return route.continue();
          }
          if (
            url.origin !== info.project.use.baseURL ||
            url.pathname.startsWith('/socket.io')
          )
            return route.abort();
          const p = url.pathname;
          if (!p.startsWith('/api/')) return route.continue();
          const reply = (data: object) =>
            route.fulfill({ json: { success: true, ...data } });
          const item = {
            _id: requestId,
            userId: profile,
            instructorId: profile,
            orderId: order,
            courseId: course,
            amount,
            status,
            reason: 'QA',
            createdAt: '2026-01-03',
            paymentMethod: 'BANK_ACCOUNT',
            ...bank,
          };
          const items = status ? [item] : [];
          if (req.method() === 'GET') reads.push(p);
          if (area === 'courseReview' || area === 'instructorReview') {
            if (req.method() !== 'GET' && p.endsWith('/reject')) {
              calls.push({ path: p, method: req.method(), body: {} });
              return route.abort();
            }
            if (p === '/api/instructor/courses')
              return reply({
                data: {
                  courses: [
                    {
                      ...course,
                      instructorId: user,
                      sections: [],
                      status: 'PENDING_APPROVAL',
                      price: 250000,
                      createdAt: order.createdAt,
                      thumbnailUrl: '/assets/advanced_digital_skills.jpg',
                    },
                  ],
                },
              });
            if (p.endsWith('/instructor-applications'))
              return reply({
                data: {
                  applications: [
                    {
                      ...user,
                      _id: requestId,
                      userId: { ...user, avatarUrl: '/favicon.svg' },
                      status: 'PENDING',
                      expertise: 'Kiểm thử',
                      createdAt: order.createdAt,
                      experienceYears: 2,
                    },
                  ],
                  summary: { pending: 1, approved: 0, rejected: 0, total: 1 },
                },
              });
          }
          if (p === '/api/auth/me')
            return reply({
              user: profile,
              accessToken: 'demo.payload.signature',
            });
          if (p === '/api/courses/qa')
            return reply({
              data: {
                ...course,
                instructorName: 'Demo',
                price: 250000,
                sections: [],
                skills: [],
                learningOutcomes: [],
              },
            });
          if (p.endsWith('/reviews'))
            return reply({
              data: {
                stats: {
                  totalReviews: 1,
                  averageRating: 5,
                  starPercentages: { 5: 100 },
                },
                reviews: [
                  {
                    _id: requestId,
                    userId: { _id: orderId, fullName: 'Học viên QA' },
                    rating: 5,
                    comment: 'Đánh giá mẫu QA',
                    createdAt: '2026-01-01',
                    replies: [],
                  },
                ],
              },
            });
          if (p === '/api/categories')
            return reply({
              data: [{ _id: course._id, name: 'Kiểm thử', slug: 'qa' }],
            });
          if (p.endsWith('/my-application'))
            return reply({
              data: options.application
                ? {
                    ...user,
                    status: options.application,
                    expertise: 'Kiểm thử',
                    phoneNumber: '0900000000',
                    experienceYears: 2,
                  }
                : null,
            });
          if (p.endsWith('/instructor/balance'))
            return reply({
              data: {
                availableBalance:
                  (options.balance ?? 500000) -
                  (['PENDING', 'APPROVED'].includes(status) ? amount : 0),
                minWithdrawal: options.minimum ?? 200000,
                withdrawals: items,
                orderClearanceDetails: [],
              },
            });
          if (p.endsWith('/my-orders')) return reply({ orders: [order] });
          if (p.endsWith('/my-requests')) return reply({ requests: items });
          if (p.endsWith('/admin/requests'))
            return reply({ requests: items, withdrawals: items });
          if (p === '/api/refunds/eligibility/' + orderId)
            return reply({
              isEligible: !options.ineligible,
              errorMessage: options.ineligible,
              daysPassed: 14,
              completedLecturesCount: 2,
              estimatedPoints: 250,
              pointConversionRate: 1000,
            });
          if (
            req.method() !== 'GET' &&
            /^\/api\/(withdrawals|refunds|v1\/instructor|v1\/moderation)\//.test(
              p,
            )
          ) {
            const body = req.postData() ? req.postDataJSON() : {};
            calls.push({ path: p, method: req.method(), body });
            if (options.hold) await gate;
            if (options.offline) return route.abort('failed');
            if (options.failure)
              return route.fulfill({
                status: options.failure,
                json: { success: false, message: denied },
              });
            status = p.includes('/cancel/')
              ? 'CANCELLED'
              : body.action === 'APPROVE'
                ? 'APPROVED'
                : body.action === 'REJECT'
                  ? 'REJECTED'
                  : 'PENDING';
            if (body.amount) amount = body.amount;
            if (p === '/api/refunds/request') order.status = 'REFUND_PENDING';
            return reply({
              message: accepted,
              data: { ...body, status, _id: requestId },
            });
          }
          return reply({ data: [], items: [], total: 0 });
        });
      try {
        await test.step('Mở ' + path, () => page.goto(path));
        if (area === 'withdraw')
          await expect(page.locator('.wp-btn-refresh')).toBeEnabled({
            timeout: 15000,
          });
        await test.step(title, () => run({ page, calls, release, reads }));
        if (live && options.failure && calls.length) {
          const call = calls[0];
          const status = responses
            .find((r) => r.startsWith(call.method + ' ' + call.path + ' '))
            ?.split(' ')
            .pop();
          expect(Number(status), 'HTTP thực tế của ' + call.path).toBe(
            options.failure,
          );
        }
        await test.step('Không có lỗi JavaScript chưa xử lý', () =>
          expect(errors).toEqual([]));
      } finally {
        release();
        if (live && options.failure === 503)
          await setOutage(info.parallelIndex, false);
        if (!page.isClosed()) {
          const actual = await page.evaluate(() => ({
            url: location.pathname,
            alerts: Array.from(
              document.querySelectorAll(
                '.purr-toast-card,.purchase-alert,.adm-alert,.wp-badge,.adm-badge,.apply-alert-error,.apply-alert-success,.report-modal-error,.report-modal-success',
              ),
              (el) => ({ style: el.className, message: el.textContent }),
            ),
            invalid: Array.from(
              document.querySelectorAll<HTMLInputElement>('input:invalid'),
              (el) => [el.id, el.validationMessage],
            ),
          }));
          await info.attach('Kết quả thực tế', {
            body: JSON.stringify(
              {
                id,
                role,
                expected,
                ...actual,
                reads,
                calls,
                responses,
                errors,
                browser: browser.version(),
                time: new Date().toISOString(),
              },
              (key, value) =>
                key === 'qrCodeUrl' ? '[ảnh QR giả lập]' : value,
              2,
            ),
            contentType: 'text/plain',
          });
          const capture = (name: string) => captureUI(page, info, name);
          const toast = page.locator('.purr-toast-card').first();
          const hasToast = await toast.isVisible();
          await capture('Giao diện sau kiểm tra');
          if (hasToast) {
            await toast.waitFor({ state: 'hidden', timeout: 8000 });
            await capture('Giao diện sau khi thông báo tự đóng');
          }
        }
      }
    },
  );
}
export { expect, test };
