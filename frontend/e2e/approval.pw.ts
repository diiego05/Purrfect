import {
  accepted,
  denied,
  expect,
  requestId,
  scenario,
} from './requestFixture';

for (const kind of ['refunds', 'withdrawals']) {
  const prefix = kind === 'refunds' ? 'AR-' : 'AW-';
  const name = kind === 'refunds' ? 'hoàn tiền' : 'rút tiền';
  for (const [i, mode] of [
    'APPROVE',
    'REJECT',
    'EMPTY',
    'SPACES',
    'CLOSE',
    'WAIT',
    'CONFLICT',
    'OFFLINE',
  ].entries()) {
    const options = {
      hold: mode === 'WAIT',
      offline: mode === 'OFFLINE',
      failure: mode === 'CONFLICT' ? 409 : undefined,
    };
    const action = ['REJECT', 'EMPTY', 'SPACES'].includes(mode)
      ? 'REJECT'
      : 'APPROVE';
    const expected = ['EMPTY', 'SPACES', 'CLOSE'].includes(mode)
      ? 'Không gửi quyết định'
      : options.failure || options.offline
        ? 'Báo lỗi và giữ yêu cầu chờ duyệt'
        : 'Gửi đúng ID, quyết định, ghi chú và cập nhật trạng thái';
    scenario(
      'admin',
      prefix + '0' + (i + 1),
      'Xử lý ' + name + ' · ' + mode,
      expected,
      options,
      async ({ page, calls, release }) => {
        if (kind === 'withdrawals')
          await page.locator('.adm-tab-btn').nth(1).click();
        const row = page
          .locator('.adm-table tbody tr')
          .filter({ hasText: kind === 'withdrawals' ? 'QA Bank' : 'QA001' });
        await row
          .locator(
            action === 'APPROVE' ? '.adm-btn--approve' : '.adm-btn--reject',
          )
          .click();
        const modal = page.locator('.adm-modal-content');
        const send = modal.locator('button[type=submit]');
        await expect(send).toBeVisible();
        if (mode === 'CLOSE') {
          await modal.locator('.adm-btn-sec').click();
          await expect(modal).toHaveCount(0);
          expect(calls).toHaveLength(0);
          return;
        }
        const reason =
          mode === 'REJECT'
            ? 'Thiếu chứng từ QA'
            : mode === 'SPACES'
              ? '   '
              : '';
        if (action === 'REJECT') await modal.locator('textarea').fill(reason);
        await modal.locator('.adm-input').fill('QA-2026');
        await send.click();
        if (mode === 'EMPTY' || mode === 'SPACES') {
          await expect(modal.locator('textarea')).toBeFocused();
          await expect(modal.getByRole('alert')).toBeVisible();
          await expect(modal.getByRole('alert')).toContainText('lý do từ chối');
          expect(calls).toHaveLength(0);
          return;
        }
        await expect.poll(() => calls.length).toBe(1);
        if (options.hold) {
          await expect(send).toBeDisabled();
          release();
        }
        await expect(page.locator('.adm-alert')).toBeAttached();
        expect(calls).toEqual([
          {
            method: 'POST',
            path: '/api/' + kind + '/admin/process/' + requestId,
            body: { action, rejectionReason: reason, adminNotes: 'QA-2026' },
          },
        ]);
        if (options.failure || options.offline) {
          await expect(page.locator('.adm-alert')).toHaveClass(
            /adm-alert--error/,
          );
          if (options.failure)
            await expect(page.locator('.adm-alert')).toContainText(denied);
          await expect(row.locator('.adm-badge--pending')).toBeVisible();
          await expect(send).toBeEnabled();
        } else {
          await expect(page.locator('.adm-alert--success')).toContainText(
            accepted,
          );
          await expect(modal).toHaveCount(0);
          await expect(
            row.locator(
              action === 'APPROVE'
                ? '.adm-badge--approved'
                : '.adm-badge--rejected',
            ),
          ).toBeVisible();
        }
      },
    );
  }
  for (const [i, status] of ['APPROVED', 'REJECTED'].entries()) {
    scenario(
      'admin',
      prefix + (i ? '10' : '09'),
      'Đơn ' + name + ' đã xử lý · ' + status,
      'Không hiển thị thao tác duyệt và từ chối lần hai',
      { status },
      async ({ page }) => {
        if (kind === 'withdrawals')
          await page.locator('.adm-tab-btn').nth(1).click();
        const row = page
          .locator('.adm-table tbody tr')
          .filter({ hasText: kind === 'withdrawals' ? 'QA Bank' : 'QA001' });
        await expect(row).toBeVisible();
        await expect(
          row.locator('.adm-btn--approve,.adm-btn--reject'),
        ).toHaveCount(0);
      },
    );
  }
}
