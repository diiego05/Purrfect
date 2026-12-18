import type { Page } from '@playwright/test';
import {
  bank,
  denied,
  expect,
  orderId,
  requestId,
  scenario,
  test,
} from './requestFixture';

const live = Boolean(process.env.PURR_REAL);
const failures = [
  [200, 'HTTP 200 nhưng success=false'],
  [403, 'HTTP 403 không đủ quyền'],
  [503, 'HTTP 503 dịch vụ tạm ngưng'],
] as const;

async function fillBank(page: Page) {
  await page.locator('#bankName').fill(bank.bankName);
  await page.locator('#bankAccount').fill(bank.bankAccount);
  await page.locator('#accountHolder').fill(bank.accountHolder);
  await page.locator('#withdrawAmount').fill('250000');
}

async function openCancel(page: Page) {
  await page.locator('.purchase-tab-btn').nth(1).click();
  await page.locator('.refund-card .btn-purr-cancel-refund').click();
  await expect(page.getByRole('alertdialog')).toContainText('hủy yêu cầu');
}

const pending = { status: 'PENDING', orderStatus: 'REFUND_PENDING' };
for (const [i, [failure, label]] of failures.entries()) {
  const business = live && failure === 200;
  const errorText = (reason: string) =>
    !live
      ? denied
      : business
        ? reason
        : failure === 403
          ? 'Tài khoản của bạn đã bị khóa'
          : 'Dịch vụ tạm thời gián đoạn';
  scenario(
    'withdraw',
    'WD-' + (28 + i),
    'Rút tiền · ' + (business ? 'HTTP 400 · hạn mức tối thiểu tăng' : label),
    'Báo lỗi, giữ thông tin ngân hàng và số tiền, không tạo dòng lịch sử',
    { failure: business ? 400 : failure },
    async ({ page, calls }) => {
      await fillBank(page);
      const send = page.locator('.wp-form button[type=submit]');
      await send.click();
      await expect(page.locator('.purr-toast-error')).toContainText(
        errorText('Số tiền rút tối thiểu'),
      );
      await expect(page.locator('#withdrawAmount')).toHaveValue('250000');
      await expect(page.locator('#bankAccount')).toHaveValue(bank.bankAccount);
      await expect(page.locator('.wp-badge-pending')).toHaveCount(0);
      await expect(send).toBeEnabled();
      expect(calls).toHaveLength(1);
      expect(calls[0].path).toBe('/api/withdrawals/instructor/request');
    },
  );

  scenario(
    'refund',
    'RF-' + (26 + i),
    'Tạo đơn hoàn tiền · ' +
      (business ? 'HTTP 400 · quá hạn hoàn tiền' : label),
    'Giữ nguyên lý do và ghi chú, không đổi sang lịch sử hoàn tiền',
    { failure: business ? 400 : failure },
    async ({ page, calls }) => {
      await page.locator('.btn-purr-refund').click();
      const reason = 'Lý do cá nhân khác';
      await page.locator('.refund-select').selectOption(reason);
      await page.locator('.refund-textarea').fill('Kiểm tra giữ dữ liệu');
      await page.locator('.purr-modal-body button[type=submit]').click();
      await expect(page.locator('.purchase-alert--error')).toContainText(
        errorText('quá thời hạn 14 ngày'),
      );
      await expect(page.locator('.refund-select')).toHaveValue(reason);
      await expect(page.locator('.refund-textarea')).toHaveValue(
        'Kiểm tra giữ dữ liệu',
      );
      await expect(page.locator('.purchase-tab-btn').first()).toHaveClass(
        /active/,
      );
      expect(calls).toHaveLength(1);
      expect(calls[0].body.orderId).toBe(orderId);
    },
  );

  scenario(
    'refund',
    'RF-' + (29 + i),
    'Hủy hoàn tiền · ' + (business ? 'HTTP 409 · đơn đã được duyệt' : label),
    'Giữ đơn chờ xử lý và cho phép hủy lại, hiển thị lý do lỗi',
    { ...pending, failure: business ? 409 : failure },
    async ({ page, calls }) => {
      await openCancel(page);
      await page.locator('.purr-modal-btn-confirm').click();
      await expect(page.locator('.purchase-alert--error')).toContainText(
        errorText('Chỉ có thể hủy'),
      );
      await expect(
        page.locator('.refund-card .btn-purr-cancel-refund'),
      ).toBeEnabled();
      expect(calls).toEqual([
        { method: 'POST', path: '/api/refunds/cancel/' + requestId, body: {} },
      ]);
    },
  );

  for (const kind of ['withdrawals', 'refunds']) {
    const withdrawal = kind === 'withdrawals';
    const code = (withdrawal ? 'AW-' : 'AR-') + (11 + i);
    scenario(
      'admin',
      code,
      'Từ chối đơn ' +
        (withdrawal ? 'rút tiền' : 'hoàn tiền') +
        ' · ' +
        (business ? 'HTTP 409 · đơn đã được xử lý' : label),
      'Giữ lý do và ghi chú, không cập nhật sai trạng thái khi API từ chối',
      { failure: business ? 409 : failure },
      async ({ page, calls }) => {
        if (withdrawal) await page.locator('.adm-tab-btn').nth(1).click();
        const row = page
          .locator('.adm-table tbody tr')
          .filter({ hasText: withdrawal ? 'QA Bank' : 'QA001' });
        await row.locator('.adm-btn--reject').click();
        const modal = page.locator('.adm-modal-content');
        await modal.locator('textarea').fill('Cần đối chiếu');
        await modal.locator('.adm-input').fill('QA');
        await modal.locator('button[type=submit]').click();
        await expect(page.locator('.adm-alert--error')).toContainText(
          errorText('đã được xử lý trước đó'),
        );
        await expect(modal.locator('textarea')).toHaveValue('Cần đối chiếu');
        await expect(modal.locator('.adm-input')).toHaveValue('QA');
        await expect(row.locator('.adm-badge--pending')).toBeVisible();
        expect(calls).toEqual([
          {
            method: 'POST',
            path: '/api/' + kind + '/admin/process/' + requestId,
            body: {
              action: 'REJECT',
              rejectionReason: 'Cần đối chiếu',
              adminNotes: 'QA',
            },
          },
        ]);
      },
    );
  }
}

for (const [i, method] of ['Escape', 'bấm ngoài hộp thoại'].entries()) {
  scenario(
    'refund',
    'RF-' + (32 + i),
    'Đóng xác nhận hủy bằng ' + method,
    'Đóng hộp thoại, giữ đơn, không gửi lệnh hủy',
    pending,
    async ({ page, calls }) => {
      await openCancel(page);
      if (i === 0) await page.keyboard.press('Escape');
      else
        await page
          .locator('.purr-modal-backdrop')
          .click({ position: { x: 4, y: 4 } });
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await expect(
        page.locator('.refund-card .btn-purr-cancel-refund'),
      ).toBeEnabled();
      expect(calls).toHaveLength(0);
    },
  );
}

for (const [i, status] of ['PENDING', 'APPROVED', 'REJECTED'].entries()) {
  scenario(
    'withdraw',
    'WD-' + (31 + i),
    'Kiểm tra lịch sử rút tiền · ' + status,
    'Trừ tiền đang chờ và đã chuyển khoản, không trừ tiền bị từ chối',
    { status },
    async ({ page, calls }) => {
      const row = page.locator('tr').filter({ hasText: bank.bankAccount });
      await expect(row).toContainText(bank.accountHolder);
      await expect(row.locator('.wp-badge-' + status.toLowerCase())).toHaveText(
        ['Chờ Admin duyệt', 'Đã chuyển khoản', 'Đã từ chối'][i],
      );
      await expect(page.locator('#withdrawAmount')).toHaveAttribute(
        'max',
        status === 'REJECTED' ? '500000' : '250000',
      );
      expect(calls).toHaveLength(0);
    },
  );
}
scenario(
  'withdraw',
  'WD-34',
  'Rút hết khi số dư bằng hạn mức tùy chỉnh',
  'Gửi đúng 350.000đ, khóa gửi sau khi hết số dư',
  { minimum: 350000, balance: 350000 },
  async ({ page, calls }) => {
    await fillBank(page);
    await page.locator('.wp-btn-link-all').click();
    await expect(page.locator('#withdrawAmount')).toHaveValue('350000');
    const send = page.locator('.wp-form button[type=submit]');
    await send.click();
    await expect(page.locator('.wp-badge-pending')).toBeVisible();
    await expect(send).toBeDisabled();
    expect(calls.map((c) => c.body.amount)).toEqual([350000]);
  },
);

scenario(
  'withdraw',
  'WD-35',
  'Đổi từ QR có ảnh về tài khoản ngân hàng',
  'Gửi thông tin ngân hàng không kèm ảnh QR',
  {},
  async ({ page, calls }) => {
    await page.getByText('Gửi ảnh mã QR', { exact: true }).click();
    const buffer = await page.locator('.wp-form').screenshot();
    await page
      .locator('#qrUpload')
      .setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer });
    await expect(page.locator('.wp-qr-remove-btn')).toBeVisible();
    await page.getByText('Nhập số tài khoản', { exact: true }).click();
    await fillBank(page);
    await page.locator('.wp-form button[type=submit]').click();
    await expect(page.locator('.wp-badge-pending')).toBeVisible();
    expect(calls.map((c) => c.body)).toEqual([
      { ...bank, amount: 250000, paymentMethod: 'BANK_ACCOUNT', notes: '' },
    ]);
  },
);

for (const [i, value] of ['0.5', '49.9'].entries()) {
  scenario(
    'apply',
    'APP-' + (11 + i),
    'Số năm kinh nghiệm không nguyên · ' + value,
    'Không tự làm tròn, không gửi hồ sơ',
    {},
    async ({ page, calls }) => {
      await page.locator('#phoneNumber').fill('0900000000');
      await page.locator('#expertise-select').selectOption('Kiểm thử');
      await page.locator('#experienceYears').fill(value);
      await page.locator('.btn-apply-submit').click();
      await expect(page.locator('.apply-alert-error').first()).toContainText(
        'số nguyên',
      );
      expect(calls).toHaveLength(0);
    },
  );
}

for (const [i, application] of ['PENDING', 'REJECTED'].entries()) {
  scenario(
    'apply',
    'APP-' + (13 + i),
    'Mở lại hồ sơ · ' + application,
    'Hiển thị trạng thái và dữ liệu đã nộp mà không tự gửi lại',
    { application },
    async ({ page, calls }) => {
      await test.step('Đối chiếu trạng thái với phản hồi hồ sơ', async () => {
        await expect(
          page.locator(
            '.instructor-apply-status-card.' + application.toLowerCase(),
          ),
        ).toBeVisible();
        await expect(page.locator('#phoneNumber')).toHaveValue('0900000000');
        await expect(page.locator('#expertise-select')).toHaveValue('Kiểm thử');
        await expect(page.locator('#experienceYears')).toHaveValue('2');
      });
      expect(calls).toHaveLength(0);
      if (live && application === 'PENDING') {
        await test.step('Cập nhật đúng hồ sơ chờ duyệt và kiểm tra sau khi tải lại', async () => {
          await page.locator('#phoneNumber').fill('0900000001');
          await page
            .locator('.instructor-apply-form button[type=submit]')
            .click();
          await expect(
            page.locator('.apply-alert-success').first(),
          ).toBeVisible();
          expect(calls).toHaveLength(1);
          expect(calls[0].body.applicationId).toBe(requestId);
          await page.reload();
          await expect(page.locator('#phoneNumber')).toHaveValue('0900000001');
        });
      }
    },
  );
}
