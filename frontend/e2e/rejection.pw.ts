import { expect, scenario } from './requestFixture';

for (const area of ['courseReview', 'instructorReview'] as const) {
  const course = area === 'courseReview';
  const subject = course ? 'khóa học' : 'hồ sơ giảng viên';
  for (const reason of ['', '   ']) {
    const id = (course ? 'CR-' : 'IR-') + (reason ? '02' : '01');
    const input = reason ? 'chỉ có khoảng trắng' : 'để trống';
    const message = 'Vui lòng nhập lý do từ chối ' + subject + '.';
    scenario(
      area,
      id,
      'Từ chối ' + subject + ' · lý do ' + input,
      message + ' Giữ hộp thoại mở và không gửi yêu cầu từ chối.',
      {},
      async ({ page, calls }) => {
        await page
          .locator(
            course ? 'tbody .btn-action-reject' : '.ia-card .ia-btn-reject',
          )
          .click();
        const field = page.locator(
          course ? 'textarea[aria-invalid]' : '.ia-modal-textarea',
        );
        await field.fill(reason);
        await page
          .locator(
            course
              ? '.approval-modal-footer .btn-action-reject'
              : '.ia-btn-reject-confirm',
          )
          .click();
        const alert = page.locator(
          course ? '#course-reason-error' : '#application-reason-error',
        );
        await expect(alert).toHaveText(message);
        await expect(alert).toBeInViewport();
        await expect(field).toHaveAttribute('aria-invalid', 'true');
        await expect(field).toHaveValue(reason);
        expect(calls).toHaveLength(0);
      },
    );
  }
}
