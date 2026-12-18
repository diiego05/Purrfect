import { denied, expect, scenario, user } from './requestFixture';

for (const [i, years] of [0, 1, 49, 50].entries()) {
  scenario(
    'apply',
    'APP-0' + (i + 1),
    'Đăng ký giảng viên với ' + years + ' năm kinh nghiệm',
    'Gửi đúng hồ sơ và chuyển sang chờ xét duyệt',
    {},
    async ({ page, calls }) => {
      await expect(page.locator('#fullName')).toHaveValue(user.fullName);
      await page.locator('#phoneNumber').fill('0900000000');
      await page.locator('#experienceYears').fill(String(years));
      const expertise = i % 2 ? 'QA tự động' : 'Kiểm thử';
      await page
        .locator('#expertise-select')
        .selectOption(i % 2 ? 'OTHER' : expertise);
      if (i % 2) await page.locator('#expertise').fill(' QA tự động ');
      await page.locator('#bio').fill(' Hồ sơ QA ');
      await page.locator('.instructor-apply-form button[type=submit]').click();
      await expect(
        page.locator('.instructor-apply-status-card.pending'),
      ).toBeVisible();
      expect(calls).toEqual([
        {
          method: 'POST',
          path: '/api/v1/instructor/apply',
          body: {
            fullName: user.fullName,
            email: user.email,
            phoneNumber: '0900000000',
            expertise,
            experienceYears: years,
            bio: 'Hồ sơ QA',
          },
        },
      ]);
    },
  );
}
for (const [i, field] of [
  'phoneNumber',
  'expertise-select',
  'expertise',
  'negative',
  'aboveMax',
].entries()) {
  scenario(
    'apply',
    'APP-0' + (5 + i),
    'Hồ sơ không hợp lệ · ' + field,
    'Chặn gửi đơn và chỉ ra dữ liệu thiếu hoặc ngoài giới hạn',
    {},
    async ({ page, calls }) => {
      if (field !== 'phoneNumber')
        await page.locator('#phoneNumber').fill('0900000000');
      if (field !== 'expertise-select')
        await page
          .locator('#expertise-select')
          .selectOption(field === 'expertise' ? 'OTHER' : 'Kiểm thử');
      const range = field === 'negative' || field === 'aboveMax';
      if (range)
        await page
          .locator('#experienceYears')
          .fill(field === 'negative' ? '-1' : '51');
      await page.locator('.instructor-apply-form button[type=submit]').click();
      const error = page.locator('.apply-alert-error').first();
      if (range) {
        await expect(
          page.locator('.apply-alert-error,.apply-alert-success').first(),
        ).toBeVisible();
        expect(
          calls,
          'Số năm ngoài khoảng 0–50 phải bị chặn trước khi gửi',
        ).toHaveLength(0);
        await expect(error).toContainText(/kinh nghiệm/i);
        await page.evaluate(() =>
          window.scrollTo({
            top: document.body.scrollHeight,
            behavior: 'instant',
          }),
        );
        await expect(page.locator('.site-header')).not.toBeInViewport();
      } else {
        await expect(error).toContainText(
          field === 'phoneNumber' ? 'điện thoại' : 'chuyên môn',
        );
      }
      expect(calls).toHaveLength(0);
    },
  );
}
scenario(
  'apply',
  'APP-10',
  'Máy chủ từ chối hồ sơ trùng',
  'Hiện lỗi và giữ dữ liệu đã nhập',
  { failure: 409 },
  async ({ page, calls }) => {
    await page.locator('#phoneNumber').fill('0900000000');
    await page.locator('#expertise-select').selectOption('Kiểm thử');
    await page.locator('.instructor-apply-form button[type=submit]').click();
    await expect(page.locator('.apply-alert-error').first()).toContainText(
      process.env.PURR_REAL ? 'Hồ sơ đã thay đổi' : denied,
    );
    await expect(page.locator('#phoneNumber')).toHaveValue('0900000000');
    expect(calls).toHaveLength(1);
  },
);
