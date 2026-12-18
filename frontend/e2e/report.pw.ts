import type { Page } from '@playwright/test';
import { denied, expect, requestId, scenario, test } from './requestFixture';

async function openReport(page: Page) {
  await test.step('Mở đánh giá của học viên khác và chọn Báo cáo', async () => {
    await page.locator('.purr-content-tabs .tab-btn').nth(3).click();
    await page.locator('.review-report-btn').click();
    await expect(page.locator('.report-modal-preview')).toContainText(
      'Đánh giá mẫu QA',
    );
  });
}

const reasons = [
  'SPAM',
  'INAPPROPRIATE',
  'HARASSMENT',
  'MALICIOUS_LINK',
  'OFF_TOPIC',
  'OTHER',
];
for (const [i, reason] of reasons.entries()) {
  scenario(
    'report',
    'REP-0' + (i + 1),
    'Báo cáo đánh giá · ' + reason,
    'Một POST đúng lý do và ID, bỏ khoảng trắng, hiển thị xác nhận',
    {},
    async ({ page, calls }) => {
      await openReport(page);
      await page
        .locator('.report-reason-item')
        .filter({ has: page.locator('input[value="' + reason + '"]') })
        .click();
      await page
        .locator('#reportDetails')
        .fill(i === 0 ? '   ' : '  Thông tin QA  ');
      await page.locator('.report-btn-submit').click();
      await expect(page.locator('.report-modal-success')).toBeVisible();
      expect(calls).toEqual([
        {
          method: 'POST',
          path: '/api/v1/moderation/report',
          body: {
            targetId: requestId,
            targetType: 'REVIEW',
            reason,
            ...(i ? { details: 'Thông tin QA' } : {}),
          },
        },
      ]);
    },
  );
}
scenario(
  'report',
  'REP-07',
  'Nhập 501 ký tự mô tả',
  'Giới hạn nội dung ở 500 ký tự',
  {},
  async ({ page, calls }) => {
    await openReport(page);
    await page.locator('#reportDetails').fill('a'.repeat(501));
    await expect(page.locator('#reportDetails')).toHaveValue('a'.repeat(500));
    await page.locator('.report-btn-submit').click();
    await expect(page.locator('.report-modal-success')).toBeVisible();
    expect(calls[0].body.details).toBe('a'.repeat(500));
  },
);
scenario(
  'report',
  'REP-08',
  'Hủy báo cáo đang soạn',
  'Đóng hộp thoại, không gửi',
  {},
  async ({ page, calls }) => {
    await openReport(page);
    await page.locator('#reportDetails').fill('QA');
    await page.locator('.report-btn-cancel').click();
    await expect(page.locator('.report-modal-dialog')).toHaveCount(0);
    expect(calls).toHaveLength(0);
  },
);
scenario(
  'report',
  'REP-09',
  'Báo cáo trùng bị từ chối',
  'Hiện lỗi và giữ lại nội dung',
  { failure: 409 },
  async ({ page, calls }) => {
    await openReport(page);
    await page.locator('#reportDetails').fill('QA');
    await page.locator('.report-btn-submit').click();
    await expect(page.locator('.report-modal-error')).toContainText(denied);
    await expect(page.locator('#reportDetails')).toHaveValue('QA');
    expect(calls).toHaveLength(1);
  },
);
scenario(
  'report',
  'REP-10',
  'Chờ xử lý báo cáo',
  'Khóa hai nút và chỉ gửi một yêu cầu',
  { hold: true },
  async ({ page, calls, release }) => {
    await openReport(page);
    await page.locator('.report-btn-submit').click();
    await expect.poll(() => calls.length).toBe(1);
    await expect(page.locator('.report-btn-submit')).toBeDisabled();
    await expect(page.locator('.report-btn-cancel')).toBeDisabled();
    release();
    await expect(page.locator('.report-modal-success')).toBeVisible();
    expect(calls).toHaveLength(1);
  },
);
