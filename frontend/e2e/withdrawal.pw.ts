import type { Page } from '@playwright/test';
import { bank, denied, expect, scenario, test } from './requestFixture';

const endpoint = '/api/withdrawals/instructor/request';
const submit = (page: Page) => page.locator('.wp-form button[type=submit]');
const amount = (page: Page) => page.locator('#withdrawAmount');
const fillBank = async (page: Page) =>
  test.step('Điền ngân hàng, STK có số 0 đầu và tên chủ tài khoản', async () => {
    await page.locator('#bankName').fill(' QA Bank ');
    await page.locator('#bankAccount').fill(' 00123456 ');
    await page.locator('#accountHolder').fill(' demo qa ');
  });
const qr = async (page: Page) => {
  await page.getByText('Gửi ảnh mã QR', { exact: true }).click();
  await expect(page.locator('#qrUpload')).toBeAttached();
};
const image = {
  name: 'fixture.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
    'base64',
  ),
};

for (const [id, value, validity] of [
  ['01', '', 'valueMissing'],
  ['02', '-1', 'rangeUnderflow'],
  ['03', '0', 'rangeUnderflow'],
  ['04', '199999', 'rangeUnderflow'],
  ['05', '500001', 'rangeOverflow'],
  ['06', '200000.5', 'stepMismatch'],
] as const) {
  scenario(
    'withdraw',
    'WD-' + id,
    'Rút số tiền ' + (value || 'trống'),
    'Chặn gửi · ' + validity,
    {},
    async ({ page, calls }) => {
      await fillBank(page);
      await amount(page).fill(value);
      await submit(page).click();
      await expect(amount(page)).toBeFocused();
      expect(
        await amount(page).evaluate(
          (el: HTMLInputElement, key) => el.validity[key],
          validity,
        ),
      ).toBe(true);
      expect(calls).toHaveLength(0);
    },
  );
}

for (const [id, value, minimum] of [
  ['07', 200000, 200000],
  ['08', 200001, 200000],
  ['09', 499999, 200000],
  ['10', 500000, 200000],
  ['11', 125000, 125000],
] as const) {
  scenario(
    'withdraw',
    'WD-' + id,
    'Gửi yêu cầu rút ' + value + 'đ qua ngân hàng',
    'Một POST đúng số tiền, chuẩn hóa tên và ghi chú, xóa số tiền và cập nhật lịch sử chờ duyệt',
    { minimum },
    async ({ page, calls }) => {
      await fillBank(page);
      if (value === 500000) await page.locator('.wp-btn-link-all').click();
      else await amount(page).fill(String(value));
      await expect(amount(page)).toHaveValue(String(value));
      await page.locator('#withdrawNotes').fill('  QA  ');
      await submit(page).click();
      await expect(page.locator('.wp-badge-pending')).toBeVisible();
      expect(calls).toEqual([
        {
          path: endpoint,
          method: 'POST',
          body: {
            ...bank,
            amount: value,
            paymentMethod: 'BANK_ACCOUNT',
            notes: 'QA',
          },
        },
      ]);
      await expect(amount(page)).toHaveValue('');
      await expect(page.locator('#withdrawNotes')).toHaveValue('');
      await expect(amount(page)).toHaveAttribute('max', String(500000 - value));
    },
  );
}
for (const [i, field] of [
  'bankName',
  'bankAccount',
  'accountHolder',
].entries()) {
  for (const spaces of [false, true]) {
    scenario(
      'withdraw',
      'WD-' + (12 + i * 2 + Number(spaces)),
      field + (spaces ? ' chỉ có khoảng trắng' : ' trống'),
      'Không gửi yêu cầu, báo lỗi trường ngân hàng',
      {},
      async ({ page, calls }) => {
        await fillBank(page);
        await amount(page).fill('250000');
        const input = page.locator('#' + field);
        await input.fill(spaces ? '   ' : '');
        await submit(page).click();
        if (spaces)
          await expect(page.locator('.purr-toast-error')).toContainText(
            'đầy đủ',
          );
        else await expect(input).toBeFocused();
        expect(calls).toHaveLength(0);
      },
    );
  }
}
for (const [i, balance] of [0, 199999].entries()) {
  scenario(
    'withdraw',
    'WD-' + (18 + i),
    'Rút toàn bộ khi số dư ' + balance,
    'Khóa nút gửi và cảnh báo dưới hạn mức',
    { balance },
    async ({ page, calls }) => {
      await expect(amount(page)).toHaveAttribute('max', String(balance));
      await page.locator('.wp-btn-link-all').click();
      await expect(page.locator('.purr-toast-warning')).toContainText(
        'chưa đạt',
      );
      await expect(submit(page)).toBeDisabled();
      expect(calls).toHaveLength(0);
    },
  );
}
scenario(
  'withdraw',
  'WD-20',
  'Rút bằng QR không có ảnh',
  'Báo thiếu ảnh, không gửi',
  {},
  async ({ page, calls }) => {
    await qr(page);
    await amount(page).fill('250000');
    await submit(page).click();
    await expect(page.locator('.purr-toast-error')).toContainText(
      'tải lên ảnh',
    );
    expect(calls).toHaveLength(0);
  },
);
scenario(
  'withdraw',
  'WD-21',
  'Đổi từ ngân hàng sang QR và gửi',
  'Gửi ảnh PNG, không kèm trường ngân hàng, trở về chế độ ngân hàng',
  {},
  async ({ page, calls }) => {
    await fillBank(page);
    await qr(page);
    await amount(page).fill('250000');
    await page.locator('#qrUpload').setInputFiles(image);
    await expect(page.locator('.wp-qr-remove-btn')).toBeVisible();
    await submit(page).click();
    await expect(page.locator('.wp-badge-pending')).toBeVisible();
    expect(calls).toEqual([
      {
        path: endpoint,
        method: 'POST',
        body: {
          amount: 250000,
          paymentMethod: 'QR',
          notes: '',
          qrCodeUrl: 'data:image/png;base64,' + image.buffer.toString('base64'),
        },
      },
    ]);
    await expect(page.locator('#bankName')).toBeVisible();
  },
);
scenario(
  'withdraw',
  'WD-22',
  'Ảnh QR lớn hơn 5MB một byte',
  'Báo lỗi dung lượng, bỏ chọn tệp',
  {},
  async ({ page, calls }) => {
    await qr(page);
    await page
      .locator('#qrUpload')
      .setInputFiles({ ...image, buffer: Buffer.alloc(5242881) });
    await expect(page.locator('.purr-toast-error')).toContainText('5MB');
    await expect(page.locator('#qrUpload')).toHaveValue('');
    expect(calls).toHaveLength(0);
  },
);
scenario(
  'withdraw',
  'WD-23',
  'Xóa ảnh QR sau khi chọn',
  'Hiện lại vùng tải lên, chặn gửi',
  {},
  async ({ page, calls }) => {
    await qr(page);
    await page.locator('#qrUpload').setInputFiles(image);
    await page.locator('.wp-qr-remove-btn').click();
    await expect(page.locator('#qrUpload')).toBeAttached();
    await amount(page).fill('300000');
    await submit(page).click();
    await expect(page.locator('.purr-toast-error')).toContainText(
      'tải lên ảnh',
    );
    expect(calls).toHaveLength(0);
  },
);
scenario(
  'withdraw',
  'WD-24',
  'Yêu cầu đang chờ máy chủ',
  'Nút gửi khóa trong khi chờ, chỉ gửi một lần',
  { hold: true },
  async ({ page, calls, release }) => {
    await fillBank(page);
    await amount(page).fill('300000');
    await submit(page).click();
    await expect.poll(() => calls.length).toBe(1);
    await expect(submit(page)).toBeDisabled();
    release();
    await expect(page.locator('.wp-badge-pending')).toBeVisible();
    expect(calls).toHaveLength(1);
  },
);
for (const [i, options] of [
  { offline: true },
  { failure: 400 },
  { failure: 500 },
].entries()) {
  scenario(
    'withdraw',
    'WD-' + (25 + i),
    'Lỗi gửi yêu cầu ' + (options.failure || 'mất mạng'),
    'Báo lỗi, giữ lại số tiền, cho phép thử lại',
    options,
    async ({ page, calls }) => {
      await fillBank(page);
      await amount(page).fill('300000');
      await submit(page).click();
      await expect(page.locator('.purr-toast-message').first()).toBeVisible();
      expect(calls).toHaveLength(1);
      await expect(page.locator('.purr-toast-card').first()).toHaveClass(
        /purr-toast-error/,
      );
      await expect(page.locator('.purr-toast-error')).toContainText(
        options.failure ? denied : /.+/,
      );
      await expect(amount(page)).toHaveValue('300000');
      await expect(submit(page)).toBeEnabled();
    },
  );
}
