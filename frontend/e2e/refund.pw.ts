import type { Page } from '@playwright/test';
import {
  accepted,
  denied,
  expect,
  orderId,
  requestId,
  scenario,
  test,
} from './requestFixture';

const open = (page: Page) => page.locator('.btn-purr-refund').click();
const send = (page: Page) =>
  page.locator('.purr-modal-body button[type=submit]');
const eligibility = '/api/refunds/eligibility/' + orderId;
const reasons = [
  'Khóa học không phù hợp với mục tiêu học tập',
  'Nội dung khóa học không đúng như phần giới thiệu',
  'Chất lượng video hoặc âm thanh bài giảng không tốt',
  'Mua nhầm khóa học hoặc chọn sai lộ trình',
  'Lý do cá nhân khác',
];

for (const [i, reason] of reasons.entries()) {
  const notes = i ? 'Nội dung QA số ' + i : '';
  scenario(
    'refund',
    'RF-0' + (i + 1),
    'Gửi hoàn tiền · ' + reason,
    'Kiểm tra điều kiện, gửi đúng đơn và lý do, chuyển sang lịch sử yêu cầu chờ duyệt',
    {},
    async ({ page, calls, reads }) => {
      await open(page);
      await expect(page.locator('.refund-summary-box')).toContainText('QA001');
      expect(reads.filter((p) => p === eligibility)).toHaveLength(1);
      await test.step(
        'Chọn lý do và nhập ghi chú ' + (notes || '(trống)'),
        async () => {
          await page.locator('.refund-select').selectOption(reason);
          await page.locator('.refund-textarea').fill(notes);
          await send(page).click();
        },
      );
      await expect(page.locator('.purchase-alert--success')).toContainText(
        accepted,
      );
      await expect(
        page.locator('.refund-card .btn-purr-cancel-refund'),
      ).toBeVisible();
      expect(calls).toEqual([
        {
          method: 'POST',
          path: '/api/refunds/request',
          body: { orderId, reason, notes },
        },
      ]);
    },
  );
}

for (const [i, ineligible] of [
  'Quá 14 ngày',
  'Đã học hơn 2 bài',
  'Đã hết lượt hoàn tiền',
  'Yêu cầu đang xử lý',
].entries()) {
  scenario(
    'refund',
    'RF-0' + (6 + i),
    'API báo ' + ineligible,
    'Hiện đúng lý do, không mở biểu mẫu, không gửi POST',
    { ineligible },
    async ({ page, calls, reads }) => {
      await open(page);
      const reasons = [
        /quá thời hạn 14 ngày/,
        /truy cập từ 3 bài/,
        /hết số lần hoàn tiền/,
        /đang được xử lý/,
      ];
      await expect(page.locator('.purchase-alert--error')).toContainText(
        process.env.PURR_REAL ? reasons[i] : ineligible,
      );
      await expect(send(page)).toHaveCount(0);
      expect(reads).toContain(eligibility);
      expect(calls).toHaveLength(0);
    },
  );
}

for (const [i, orderStatus] of [
  'PENDING',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
  'REFUND_PENDING',
  'PAID',
].entries()) {
  const manual = orderStatus === 'PAID';
  scenario(
    'refund',
    'RF-' + (10 + i),
    manual ? 'Ghi danh thủ công' : 'Đơn ' + orderStatus,
    'Không cho tạo yêu cầu mới',
    { orderStatus, manual },
    async ({ page, calls }) => {
      await expect(page.locator('.order-code')).toHaveText('QA001');
      if (manual)
        await expect(page.locator('.badge-manual-enroll')).toBeVisible();
      await expect(page.locator('.btn-purr-refund')).toHaveCount(0);
      expect(calls).toHaveLength(0);
    },
  );
}
scenario(
  'refund',
  'RF-16',
  'Đóng biểu mẫu và mở lại',
  'Xóa ghi chú nháp, chọn lại lý do mặc định',
  {},
  async ({ page, calls }) => {
    await open(page);
    await page.locator('.refund-select').selectOption(reasons[2]);
    await page.locator('.refund-textarea').fill('Nháp');
    await page.locator('.purr-modal-footer .btn-purr-secondary').click();
    await open(page);
    await expect(page.locator('.refund-textarea')).toHaveValue('');
    await expect(page.locator('.refund-select')).toHaveValue(reasons[0]);
    expect(calls).toHaveLength(0);
  },
);
for (const [i, confirm] of [true, false].entries()) {
  scenario(
    'refund',
    'RF-' + (17 + i),
    confirm ? 'Xác nhận hủy đơn chờ duyệt' : 'Đổi ý khi hủy đơn',
    confirm ? 'Gửi đúng ID và ẩn nút hủy' : 'Không gửi và giữ nút hủy',
    { status: 'PENDING', orderStatus: 'REFUND_PENDING' },
    async ({ page, calls }) => {
      await page.locator('.purchase-tab-btn').nth(1).click();
      const cancel = page.locator('.refund-card .btn-purr-cancel-refund');
      await cancel.click();
      await expect(
        page.getByText(/Bạn có chắc chắn muốn hủy yêu cầu/),
      ).toBeVisible();
      await page
        .locator(confirm ? '.purr-modal-btn-confirm' : '.purr-modal-btn-cancel')
        .click();
      await expect(page.locator('.purr-modal-btn-confirm')).toHaveCount(0);
      if (confirm) {
        await expect(page.locator('.purchase-alert--success')).toContainText(
          accepted,
        );
        await expect(cancel).toHaveCount(0);
        expect(calls).toEqual([
          {
            method: 'POST',
            path: '/api/refunds/cancel/' + requestId,
            body: {},
          },
        ]);
      } else {
        await expect(cancel).toBeVisible();
        expect(calls).toHaveLength(0);
      }
    },
  );
}
for (const [i, status] of ['APPROVED', 'REJECTED', 'CANCELLED'].entries()) {
  scenario(
    'refund',
    'RF-' + (19 + i),
    'Lịch sử yêu cầu ' + status,
    'Không thể hủy yêu cầu đã kết thúc',
    { status },
    async ({ page }) => {
      await page.locator('.purchase-tab-btn').nth(1).click();
      await expect(page.locator('.refund-card')).toContainText('QA001');
      await expect(
        page.locator('.refund-card .btn-purr-cancel-refund'),
      ).toHaveCount(0);
    },
  );
}
for (const [i, options] of [
  { offline: true },
  { failure: 409 },
  { failure: 500 },
].entries()) {
  scenario(
    'refund',
    'RF-' + (22 + i),
    'Không tạo được đơn · ' + (options.failure || 'mất mạng'),
    'Giữ biểu mẫu, báo lỗi và cho phép gửi lại',
    options,
    async ({ page, calls }) => {
      await open(page);
      await send(page).click();
      await expect(page.locator('.purchase-alert')).toBeAttached();
      expect(calls).toHaveLength(1);
      await expect(page.locator('.purchase-alert')).toHaveClass(
        /purchase-alert--error/,
      );
      if (options.failure)
        await expect(page.locator('.purchase-alert')).toContainText(denied);
      await expect(send(page)).toBeEnabled();
    },
  );
}
scenario(
  'refund',
  'RF-25',
  'Chờ phản hồi tạo đơn',
  'Khóa nút gửi và đóng trong khi chờ',
  { hold: true },
  async ({ page, calls, release }) => {
    await open(page);
    await send(page).click();
    await expect.poll(() => calls.length).toBe(1);
    await expect(send(page)).toBeDisabled();
    await expect(
      page.locator('.purr-modal-footer .btn-purr-secondary'),
    ).toBeDisabled();
    release();
    await expect(page.locator('.refund-card')).toBeVisible();
    expect(calls).toHaveLength(1);
  },
);
