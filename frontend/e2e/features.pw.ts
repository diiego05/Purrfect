import { captureUI } from './capture';
import { expect } from '@playwright/test';
import { test, live, prepare } from '../real/session';

const id = '123456789012345678901234';
const course = {
  _id: id,
  slug: 'qa',
  title: 'Playwright cơ bản',
  description: 'Kiểm thử giao diện',
  instructorName: 'Giảng viên QA',
  instructorId: id,
  price: 0,
  thumbnail: '',
  sections: [
    {
      title: 'Mở đầu',
      lectures: [
        { _id: id, title: 'Bài học QA', type: 'DOCUMENT', isPreview: true },
      ],
    },
  ],
  skills: [],
  learningOutcomes: [],
  averageRating: 5,
  totalStudents: 1,
};
const groups = {
  GUEST: [
    [
      'BUY-06',
      '/cart',
      '.cart-page-item-card',
      'Khôi phục giỏ hàng khách',
      course.title,
    ],
    [
      'BUY-07',
      '/wishlist',
      '.wishlist-page-grid',
      'Khôi phục yêu thích của khách',
      course.title,
    ],
    ['CAT-05', '/courses/qa', '.syllabus-accordion', 'Xem đề cương', 'Mở đầu'],
    [
      'CAT-06',
      '/courses/qa',
      '.instructor-bio-card',
      'Xem thông tin giảng viên',
    ],
    ['CAT-07', '/courses/qa', '.reviews-summary-box', 'Xem tổng hợp đánh giá'],
    [
      'FLOW-01',
      '/',
      '.search-hero-title',
      'Tìm kiếm từ trang chủ',
      'Khám phá tất cả khóa học',
    ],
    ['FLOW-02', '/', '.chatbot-title', 'Mở trợ lý AI'],
    [
      'FLOW-03',
      '/register',
      '.auth-alert',
      'Cảnh báo email trùng',
      'Email này đã được sử dụng',
    ],
    ['FLOW-04', '/register', '.auth-otp-box', 'Nhập email mới để nhận OTP'],
    ['FLOW-05', '/login', '.auth-otp-box', 'Yêu cầu OTP khi quên mật khẩu'],
    ['WEB-01', '/', '.hero-section h1', 'Trang chủ'],
    ['WEB-02', '/about', 'h1', 'Giới thiệu', 'Về chúng tôi'],
    ['WEB-03', '/services', 'h1', 'Dịch vụ', 'Dịch vụ đào tạo'],
    ['WEB-04', '/support', 'h1', 'Hỗ trợ', 'Hỗ trợ khách hàng'],
    ['WEB-05', '/privacy', 'h1', 'Bảo mật', 'Chính sách bảo mật'],
    [
      'WEB-06',
      '/qa-missing',
      '.notfound-subtitle',
      'Đường dẫn không tồn tại',
      'Page Not Found',
    ],
    ['AUTH-06', '/register', 'form input[type=email]', 'Đăng ký bằng email'],
    ['AUTH-07', '/login', 'form input[type=email]', 'Khôi phục mật khẩu'],
    [
      'RBAC-01',
      '/admin/users',
      'h2',
      'Khách bị chặn khỏi quản trị',
      'Yêu cầu đăng nhập Quản trị viên',
    ],
    [
      'RBAC-02',
      '/instructor/courses',
      'h2',
      'Khách bị chặn khỏi giảng dạy',
      'Yêu cầu đăng nhập Giảng viên',
    ],
    [
      'RBAC-03',
      '/profile',
      'h2',
      'Hồ sơ yêu cầu đăng nhập',
      'Yêu cầu đăng nhập',
    ],
    [
      'RBAC-04',
      '/certificates',
      'h2',
      'Chứng chỉ yêu cầu đăng nhập',
      'Yêu cầu đăng nhập',
    ],
    [
      'CAT-01',
      '/search',
      '.search-hero-title',
      'Tìm kiếm khóa học',
      'Khám phá tất cả khóa học',
    ],
    ['CAT-02', '/category/qa', '.category-banner-title', 'Danh mục khóa học'],
    [
      'CAT-03',
      '/courses/qa',
      '.course-hero-title',
      'Chi tiết khóa học',
      course.title,
    ],
    [
      'CAT-04',
      '/instructors/' + id,
      '.public-ins-hero-name',
      'Trang công khai giảng viên',
    ],
    [
      'CERT-01',
      '/certificates/verify/INVALID',
      '.cert-verify-invalid-title',
      'Từ chối mã chứng chỉ sai',
      'Chứng chỉ không hợp lệ',
    ],
  ],
  STUDENT: [
    [
      'BUY-09',
      '/learning/qa',
      '.checkout-course-title',
      'Thanh toán từ thảo luận khi chưa ghi danh',
      course.title,
    ],
    [
      'BUY-10',
      '/checkout/qa',
      '.coupon-msg.error',
      'Thay mã hợp lệ bằng mã vượt giá khóa học',
      'vượt quá',
    ],
    [
      'BUY-08',
      '/purchase-history',
      '.purchase-tab-btn.active',
      'Xem danh sách yêu cầu hoàn tiền',
      'Yêu cầu hoàn tiền',
    ],
    [
      'QUIZ-01',
      '/learning/qa',
      '.mc-option-btn.opt-selected',
      'Bắt đầu quiz và chọn đáp án',
      'Playwright',
    ],
    ['LEARN-01', '/learning/qa', '.lecture-notes-panel', 'Mở ghi chú bài học'],
    [
      'LEARN-02',
      '/learning/qa',
      '.lecture-discussion-panel',
      'Mở thảo luận bài học',
    ],
    [
      'LEARN-03',
      '/onboarding',
      '.category-step-wrapper',
      'Chọn mục tiêu và chuyển đến bước chọn ngành',
    ],
    [
      'FLOW-06',
      '/playlists',
      'input[placeholder*="Lộ trình"]',
      'Mở trình tạo playlist',
    ],
    [
      'RBAC-05',
      '/admin/users',
      'h2',
      'Học viên bị từ chối quyền quản trị',
      '403 Forbidden',
    ],
    [
      'RBAC-06',
      '/instructor/students',
      'h2',
      'Học viên không được quản lý lớp',
      'Chức năng dành riêng cho Giảng viên',
    ],
    [
      'STU-01',
      '/profile',
      '.profile-section-heading',
      'Hồ sơ học viên',
      'Thông tin tài khoản',
    ],
    ['STU-02', '/onboarding', '.onboarding-title', 'Chọn mục tiêu học tập'],
    ['STU-03', '/my-courses', '.my-courses-title', 'Khóa học của tôi'],
    ['STU-04', '/playlists', '.playlists-main-title', 'Danh sách phát'],
    [
      'STU-05',
      '/playlists/' + id,
      '.playlist-hero-title',
      'Chi tiết danh sách phát',
      'Playlist QA',
    ],
    ['STU-06', '/messages', '.chat-sidebar-title-row', 'Tin nhắn học viên'],
    [
      'STU-07',
      '/instructor/apply',
      '.instructor-apply-container',
      'Đăng ký giảng viên',
    ],
    [
      'STU-08',
      '/learning/qa',
      '.learning-lecture-headline',
      'Mở bài học',
      'Bài học QA',
    ],
    [
      'CERT-02',
      '/certificates',
      '.certs-empty-title',
      'Học viên chưa có chứng chỉ',
      'Bạn chưa có chứng chỉ nào',
    ],
    ['BUY-01', '/cart', '.cart-page-title', 'Giỏ hàng', 'Giỏ hàng'],
    ['BUY-02', '/wishlist', '.wishlist-page-title', 'Yêu thích', 'yêu thích'],
    [
      'BUY-03',
      '/checkout',
      'h2',
      'Chặn thanh toán khi chưa có đơn',
      'Không có đơn hàng nào cần thanh toán',
    ],
    [
      'BUY-04',
      '/purchase-history',
      '.purchase-history-title',
      'Lịch sử mua hàng',
    ],
    [
      'BUY-05',
      '/payment/vnpay-return',
      '.return-title',
      'Kết quả thanh toán thiếu dữ liệu',
      'Giao dịch không thành công',
    ],
  ],
  INSTRUCTOR: [
    [
      'EDIT-01',
      '/instructor/courses',
      '.curriculum-builder',
      'Mở đề cương bài giảng',
    ],
    [
      'EDIT-02',
      '/instructor/courses',
      '.editor-body input[type=number]',
      'Mở cài đặt học phí',
    ],
    [
      'FLOW-07',
      '/instructor/courses',
      '.course-editor-title',
      'Tạo khóa học từ danh sách',
    ],
    ['INS-01', '/instructor/courses', '.instructor-title', 'Quản lý khóa học'],
    [
      'INS-02',
      '/instructor/courses/new',
      '.course-editor-title',
      'Soạn khóa học mới',
    ],
    [
      'INS-03',
      '/instructor/students',
      '.students-header-titles h1',
      'Quản lý học viên',
    ],
    [
      'INS-04',
      '/instructor/statistics',
      '.instructor-stats-title',
      'Thống kê giảng viên',
    ],
    [
      'INS-05',
      '/instructor/reviews',
      '.reviews-header-titles h1',
      'Đánh giá và phản hồi',
    ],
    [
      'INS-06',
      '/instructor/notifications',
      '.announcements-page-heading h1',
      'Thông báo khóa học',
    ],
    [
      'INS-07',
      '/instructor/messages',
      '.chat-sidebar-title-row',
      'Tin nhắn giảng viên',
    ],
    ['INS-08', '/instructor/withdrawals', '.wp-page-title', 'Rút tiền'],
    ['INS-09', '/instructor/refunds', '.rl-page-title', 'Nhật ký hoàn trả'],
    [
      'INS-10',
      '/instructor/courses/' +
        (live ? '123456789012345678901237' : id) +
        '/coupons',
      '.coupons-page-title',
      'Mã giảm giá khóa học',
    ],
  ],
  ADMIN: [
    [
      'ADM-12',
      '/admin/refunds',
      '.adm-tab-btn.active',
      'Chuyển từ hoàn tiền sang rút tiền',
      'Rút tiền giảng viên',
    ],
    [
      'FLOW-08',
      '/admin/categories',
      '#category-name-en',
      'Mở biểu mẫu thêm danh mục',
    ],
    [
      'ADM-01',
      '/admin/categories',
      'h1',
      'Danh mục',
      'Quản lý danh mục ngành học',
    ],
    ['ADM-02', '/admin/users', '.user-mgmt-title', 'Quản lý người dùng'],
    ['ADM-03', '/admin/courses', 'h1', 'Phê duyệt khóa học', 'Kiểm duyệt'],
    ['ADM-04', '/admin/statistics', '.admin-stats-title', 'Thống kê hệ thống'],
    ['ADM-05', '/admin/coupons', '.coupon-title', 'Quản lý mã giảm giá'],
    ['ADM-06', '/admin/system-configs', '.scm-title', 'Cấu hình hệ thống'],
    ['ADM-07', '/admin/refunds', '.adm-title', 'Duyệt hoàn tiền'],
    ['ADM-08', '/admin/withdrawals', '.adm-title', 'Quản lý rút tiền'],
    ['ADM-09', '/admin/moderation', '.mod-toolbar', 'Kiểm duyệt báo cáo'],
    [
      'ADM-10',
      '/admin/instructor-applications',
      '.ia-toolbar',
      'Xét đơn giảng viên',
    ],
    [
      'ADM-11',
      '/admin/messages',
      '.chat-sidebar-title-row',
      'Tin nhắn quản trị',
    ],
  ],
};

for (const [role, cases] of Object.entries(groups)) {
  test.describe(role, () => {
    for (const [code, path, selector, feature, label] of cases) {
      const expected =
        label || 'Hiển thị khu vực ' + feature + ' (' + selector + ')';
      test(
        code + ' · ' + feature,
        {
          annotation: [
            {
              type: 'Điều kiện',
              description:
                'Phiên mới · ' +
                role +
                (live ? ' · API thật' : ' · API giả lập'),
            },
            { type: 'Dữ liệu', description: path },
            { type: 'Mong đợi', description: expected },
          ],
        },
        async ({ page, browser }, info) => {
          const errors: string[] = [];
          const requests: string[] = live
            ? await prepare(page, code, role)
            : [];
          page.on('pageerror', (err) => errors.push(err.message));
          const user = {
            id,
            _id: id,
            email: 'demo@example.test',
            fullName: 'Demo QA',
            avatarUrl: '/favicon.svg',
            role,
            onboardingCompleted: path !== '/onboarding',
          };
          if (!live)
            await page.routeWebSocket('**/*', (socket) => socket.close());
          if (!live)
            await page.route('**/*', async (route) => {
              const url = new URL(route.request().url());
              if (
                url.origin === 'https://fonts.googleapis.com' ||
                url.origin === 'https://fonts.gstatic.com'
              ) {
                return route.continue();
              }
              if (url.origin !== info.project.use.baseURL) return route.abort();
              const p = url.pathname;
              if (p.startsWith('/socket.io')) return route.abort();
              if (!p.startsWith('/api/')) return route.continue();
              requests.push(route.request().method() + ' ' + p);
              const reply = (json: unknown) => route.fulfill({ json });
              if (p === '/api/auth/me')
                return reply(
                  role === 'GUEST'
                    ? { success: false }
                    : {
                        success: true,
                        user,
                        accessToken: 'demo.payload.signature',
                      },
                );
              if (p.endsWith('/reviews'))
                return reply({
                  success: true,
                  data: {
                    stats: {
                      totalReviews: 1,
                      averageRating: 5,
                      starPercentages: { 5: 100 },
                    },
                    reviews: [
                      {
                        _id: id,
                        userId: user,
                        rating: 5,
                        comment: 'Bài học hữu ích',
                        createdAt: '2026-01-01',
                        replies: [],
                      },
                    ],
                  },
                });
              if (code === 'QUIZ-01' && p.startsWith('/api/quiz-results/'))
                return reply({
                  data: p.endsWith('/start') ? { id, attempt: 1 } : [],
                });
              if (p === '/api/courses/qa' && code === 'QUIZ-01') {
                const quizData = {
                  title: 'Quiz QA',
                  questions: [
                    {
                      id: 'q1',
                      type: 'MULTIPLE_CHOICE',
                      question: 'Công cụ nào dùng để test UI?',
                      options: ['Playwright', 'MongoDB'],
                      correctAnswer: 0,
                    },
                  ],
                };
                return reply({
                  success: true,
                  data: {
                    ...course,
                    sections: [
                      {
                        title: 'QA',
                        lectures: [
                          {
                            _id: id,
                            title: 'Quiz QA',
                            type: 'QUIZ',
                            quizData,
                            isPreview: true,
                          },
                        ],
                      },
                    ],
                  },
                });
              }
              if (p === '/api/courses/qa')
                return reply({
                  success: true,
                  data: ['BUY-09', 'BUY-10'].includes(code)
                    ? { ...course, price: 100000 }
                    : course,
                });
              if (p === '/api/coupons/validate') {
                const body = route.request().postDataJSON();
                if (
                  body.code === 'SAVE' &&
                  body.orderAmount === 100000 &&
                  body.courseId === id
                ) {
                  return reply({
                    valid: true,
                    discountAmount: 20000,
                    finalAmount: 80000,
                  });
                }
                return route.fulfill({
                  status: 400,
                  json: {
                    valid: false,
                    message: 'Mức giảm vượt quá giá khóa học',
                  },
                });
              }
              if (p.includes('/courses/instructor/'))
                return reply({
                  success: true,
                  data: { instructor: user, courses: [course] },
                });
              if (p === '/api/auth/check-email')
                return reply({ success: true, exists: code === 'FLOW-03' });
              if (p.endsWith('/banners')) return reply({ banners: [] });
              if (p === '/api/playlists/' + id)
                return reply({
                  success: true,
                  playlist: {
                    _id: id,
                    name: 'Playlist QA',
                    courses: [],
                    userId: user,
                  },
                });
              if (p === '/api/courses/home')
                return reply({
                  success: true,
                  data: { forYou: [], bestSellers: [], newReleases: [] },
                });
              const stats = {
                total: 0,
                published: 0,
                pendingApproval: 0,
                draft: 0,
                active: 0,
                blocked: 0,
              };
              const summary = {
                pending: 0,
                approved: 0,
                rejected: 0,
                total: 0,
                resolved: 0,
                dismissed: 0,
              };
              if (p === '/api/instructor/courses')
                return reply({ success: true, data: { courses: [], stats } });
              if (p.endsWith('/users'))
                return reply({ success: true, data: { users: [], stats } });
              if (p.endsWith('/moderation/reports'))
                return reply({ success: true, data: { reports: [], summary } });
              if (p.endsWith('/instructor-applications'))
                return reply({
                  success: true,
                  data: { applications: [], summary },
                });
              if (p.endsWith('/statistics')) {
                const monthly = Array.from({ length: 12 }, (_, i) => ({
                  monthNumber: i + 1,
                  monthLabel: 'Tháng ' + (i + 1),
                  newInstructors: 0,
                  cumulativeTotal: 0,
                  revenue: 0,
                  commission: 0,
                  orders: 0,
                }));
                return reply({
                  success: true,
                  data: {
                    coursesStats: {
                      totalCourses: 0,
                      coursesList: [],
                      publishedCourses: 0,
                      pendingCourses: 0,
                      draftCourses: 0,
                      disabledCourses: 0,
                    },
                    revenueStats: {
                      year: 2026,
                      monthlyBreakdown: monthly,
                      totalAccumulatedRevenue: 0,
                    },
                    summary: {
                      appStats: summary,
                      totalPaidOrders: 0,
                      currentYear: 2026,
                      currentMonthNum: 1,
                      currentMonthRevenue: 0,
                      totalAccumulatedRevenue: 0,
                      totalCommissionRevenue: 0,
                    },
                    revenueChart: { monthly },
                    instructorChart: { monthly },
                  },
                });
              }
              if (p.includes('verify') || p.includes('vnpay'))
                return reply({ success: false });
              if (p.includes('enrollment'))
                return reply({ success: true, isEnrolled: code !== 'BUY-09' });
              if (p.endsWith('/conversations'))
                return reply({ success: true, data: [], total: 0 });
              return reply({
                success: true,
                data: [],
                coupons: [],
                courses: [],
                categories: [],
                users: [],
                orders: [],
                items: [],
                total: 0,
              });
            });
          let target = page.locator(selector);
          if (label) target = target.filter({ hasText: label });
          target = target.first();
          try {
            if (code === 'BUY-06' || code === 'BUY-07')
              await test.step('Chuẩn bị một khóa học lưu trong trình duyệt khách', async () => {
                await page.addInitScript(
                  ({ key, item }) => {
                    localStorage.setItem(key, JSON.stringify([item]));
                  },
                  {
                    key:
                      code === 'BUY-06'
                        ? 'purr_guest_cart'
                        : 'purr_guest_wishlist',
                    item: {
                      _id: 'guest-qa',
                      userId: 'guest',
                      courseId: course,
                      createdAt: '2026-01-01',
                    },
                  },
                );
              });
            await test.step(
              'Truy cập ' + path + ' với vai trò ' + role,
              async () => {
                await page.goto(path);
              },
            );
            if (code === 'AUTH-07' || code === 'FLOW-05')
              await test.step('Chọn Quên mật khẩu', async () => {
                await page.locator('.auth-forgot-link').click();
                await expect(page.locator('.auth-forgot-link')).toHaveCount(0);
              });
            if (code.startsWith('FLOW-'))
              await test.step(feature, async () => {
                if (code === 'FLOW-01') {
                  const field = page.locator('.search-input:visible').first();
                  await field.fill('Playwright');
                  await field.press('Enter');
                  await expect(page).toHaveURL('/search?q=Playwright');
                } else if (code === 'FLOW-02') {
                  await page.locator('.header-ai-btn:visible').first().click();
                  await expect(page.locator('.chatbot-input')).toBeVisible();
                } else if (['FLOW-03', 'FLOW-04', 'FLOW-05'].includes(code)) {
                  const form = page.locator('form:has(input[type=email])');
                  await form.locator('input[type=email]').fill(user.email);
                  await form.locator('button[type=submit]').click();
                  if (code !== 'FLOW-03')
                    await expect(page.locator('.auth-otp-box')).toHaveCount(6);
                } else {
                  const button =
                    code === 'FLOW-06'
                      ? 'Tạo playlist mới'
                      : code === 'FLOW-07'
                        ? 'Tạo khóa học mới'
                        : 'Thêm danh mục mới';
                  await page
                    .getByRole('button', { name: button })
                    .first()
                    .click();
                }
              });
            const tabs: Record<string, [string, number]> = {
              'BUY-08': ['.purchase-tab-btn', 1],
              'CAT-05': ['.purr-content-tabs .tab-btn', 1],
              'CAT-06': ['.purr-content-tabs .tab-btn', 2],
              'CAT-07': ['.purr-content-tabs .tab-btn', 3],
              'LEARN-01': ['.learning-tab-btn', 1],
              'LEARN-02': ['.learning-tab-btn', 2],
              'ADM-12': ['.adm-tab-btn', 1],
            };
            if (tabs[code])
              await test.step(feature, async () => {
                const [buttons, index] = tabs[code];
                await page.locator(buttons).nth(index).click();
              });
            if (code === 'LEARN-03')
              await test.step(feature, async () => {
                await page.locator('.season-card-label').first().click();
                await page.locator('.onboarding-next-btn').click();
              });
            if (code.startsWith('EDIT-'))
              await test.step(feature, async () => {
                await page
                  .getByRole('button', { name: 'Tạo khóa học mới' })
                  .click();
                await page
                  .locator('.editor-tab-item')
                  .nth(code === 'EDIT-01' ? 1 : 2)
                  .click();
              });
            if (code === 'BUY-09')
              await test.step(feature, async () => {
                await page.locator('.learning-tab-btn').nth(2).click();
                await page.locator('.discussion-locked-banner button').click();
                await expect(page).toHaveURL('/checkout/qa');
              });
            if (code === 'BUY-10')
              await test.step(feature, async () => {
                const field = page.locator('.coupon-text-input');
                const apply = page.locator('.coupon-apply-btn');
                await field.fill('SAVE');
                await apply.click();
                await expect(page.locator('.discount-line')).toBeVisible();
                await field.fill('OVER');
                await apply.click();
                await expect(page.locator('.coupon-msg.error')).toBeVisible();
                await expect(page.locator('.discount-line')).toHaveCount(0);
              });
            if (code === 'QUIZ-01')
              await test.step(feature, async () => {
                await page.locator('.btn-start-exam-now').click();
                await page
                  .locator('.mc-option-btn')
                  .filter({ hasText: 'Playwright' })
                  .click();
              });
            await test.step(expected, async () => {
              if (live && code === 'INS-10') {
                await expect(
                  page.locator('.coupons-page-course-name'),
                ).toHaveText(course.title);
                await expect(page.locator('.purr-toast-error')).toHaveCount(0);
              }
              await expect(target).toBeVisible();
              if (await target.evaluate((el) => el instanceof HTMLInputElement))
                await expect(target).toBeEditable();
              else await expect(target).toContainText(/\S/);
              expect(errors).toEqual([]);
            });
          } finally {
            await info.attach('Kết quả thực tế', {
              body: JSON.stringify(
                {
                  code,
                  role,
                  path,
                  expected,
                  url: page.url(),
                  visible: await target.isVisible(),
                  text: (await target.allTextContents())
                    .join(' ')
                    .trim()
                    .slice(0, 300),
                  requests,
                  errors,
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
        },
      );
    }
  });
}
