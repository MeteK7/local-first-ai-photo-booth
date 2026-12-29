import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, Page, test } from '@playwright/test';

const sample = readFileSync(resolve('e2e/fixtures/fictional-customer.jpg'));
const photos = '/api/sessions/current/photos';

async function mockBooth(page: Page, options: { active?: boolean; failUpload?: boolean } = {}) {
  const unexpected: string[] = [], operations: unknown[] = [];
  const cloudRows = [1, 2, 3].map(index => ({ id: 'photo-' + index, session_id: 'session-reference-' + index,
    kind: 'creative', uploaded_at: '2026-12-01T12:00:00Z', created_at: '2026-12-01T12:00:00Z', age_days: 2,
    byte_size: 1200000, upload_status: 'ready', cloud_state: index === 2 ? 'in-trash' : 'exists',
    sharing_status: index === 3 ? 'restricted' : 'shared', desired_access: 'shared', last_sync_at: '2026-12-03T11:00:00Z',
    restricted_at: null, deleted_at: null as string | null, outside_folder: index === 2, is_test: true, local_exists: true, last_error: null }));
  await page.route('**/*', route => {
    if (!['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname)) {
      unexpected.push(route.request().url()); return route.abort();
    }
    return route.continue();
  });
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    const json = (data: unknown) => route.fulfill({ json: data });
    if (path === '/api/admin/kiosk/status') return json({ enabled: true, locked: !page.url().includes('/admin'), idle_minutes: 10,
      expires_at: page.url().includes('/admin') ? new Date(Date.now() + 600000).toISOString() : null, os_enforcement: 'deployment_required' });
    if (path === '/api/admin/kiosk/activity') return route.fulfill({ status: 204 });
    if (path === '/api/developer/status') return json({ enabled: false, mode: 'simulate', pending_off: false });
    if (path === '/api/admin/overview') return json({ username: 'operator', database: 'ready', camera: 'unavailable', storage: 'Local test storage', sessions: [] });
    if (path === '/api/health/ready') return json({ database: 'ready', storage: 'ready' });
    if (path === '/api/admin/printer/settings') return json({ printer: null, capabilities: null });
    if (path === '/api/admin/camera/settings') return json({ mode: 'auto', state: 'unavailable', active_camera: null, messages: [] });
    if (path === '/api/admin/developer') return json({ enabled: false, active_session: false, mode: 'simulate', delay: 5,
      outcome: 'success', replay_results: [], replay_entries: 0, samples_folder: 'Local samples', prints_folder: 'Local test prints' });
    if (path === '/api/admin/qr/settings') return json({ mode: 'google-drive', changed_at: '2026-12-03T10:00:00Z',
      active_session: options.active ?? false, developer_enabled: false, allow_test_uploads: false, pending_cancellations: 1,
      connection: { state: 'authorized', account: 'booth@example.invalid', checked_at: '2026-12-03T11:00:00Z', error: null, authorization_url: null } });
    if (path === '/api/admin/qr/photos') {
      const page = Number(url.searchParams.get('page') ?? 1);
      return json({ items: cloudRows.slice((page - 1) * 2, page * 2), total: 3, page, page_size: 2 });
    }
    if (path.startsWith('/api/admin/qr/photos/') && path.endsWith('/thumbnail')) return route.fulfill({ contentType: 'image/jpeg', body: sample });
    if (path.startsWith('/api/admin/qr/photos/') && path.endsWith('/action')) {
      const body = request.postDataJSON(); operations.push(body);
      const row = cloudRows.find(item => path.includes('/' + item.id + '/'))!;
      if (body.action === 'delete') { row.cloud_state = 'deleted'; row.deleted_at = new Date().toISOString(); row.sharing_status = 'restricted'; }
      return json(row);
    }
    if (path === '/api/sessions/current') return json({ id: 'customer-session', state: 'active', experience: 'single', qr_provider: 'google-drive' });
    if (path === photos + '/latest') return json({ id: 'selected-photo', width: 1200, height: 1800, byte_size: sample.length });
    if (path === photos + '/creative') return json([]);
    if (path === photos + '/creative/prepare') return json([]);
    if (path === photos + '/ai') return json({ enabled: false, reason: 'unconfigured', provider: 'mock', remaining: 3,
      daily_remaining: 100, consent_version: 'test', themes: [], jobs: [] });
    if (path === photos + '/print-jobs') return json(null);
    if (path.endsWith('/preview')) return route.fulfill({ contentType: 'image/jpeg', body: sample });
    if (path === photos + '/phone-links/settings') return json({ provider: 'google-drive', available: true, test_uploads_allowed: true });
    if (path === photos + '/phone-links') {
      operations.push(request.postDataJSON());
      if (options.failUpload) return route.fulfill({ status: 503, json: { messages: [{ key: 'qr.unavailable' }] } });
      return json({ provider: 'google-drive', url: 'https://drive.google.com/mock-photo',
        qr_image: 'data:image/jpeg;base64,' + sample.toString('base64'), expires_at: null });
    }
    if (path === '/api/sessions/current/finish') return json({ id: 'customer-session', state: 'canceled', cloud_deletion_pending: true });
    unexpected.push(path); return route.abort();
  });
  return { unexpected, operations };
}

for (const language of ['en', 'tr'] as const) {
  test(`Drive administration confirms deletion, paginates and reports trash accurately (${language})`, async ({ page }, info) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    const booth = await mockBooth(page);
    await page.goto('/admin');
    if (language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
    await page.getByRole('tab', { name: language === 'tr' ? 'Fotoğraf Teslimi' : 'Photo Delivery', exact: true }).click();
    const panel = page.locator('app-qr-downloads');
    await expect(panel.getByText('booth@example.invalid', { exact: true })).toBeVisible();
    await expect(panel.getByRole('cell').filter({ hasText: language === 'en' ? 'In trash (link may still work)' : 'Çöp kutusunda (bağlantı hâlâ çalışabilir)' })).toBeVisible();
    await panel.screenshot({ path: info.outputPath('qr-admin-' + language + '.png') });
    const remove = language === 'en' ? 'Delete permanently' : 'Kalıcı olarak sil';
    await panel.getByRole('row').filter({ hasText: 'session-reference-1' }).getByRole('button', { name: remove, exact: true }).click();
    const dialog = panel.getByRole('dialog');
    await expect(dialog).toBeVisible(); expect(booth.operations).toHaveLength(0);
    await page.keyboard.press('Escape'); expect(booth.operations).toHaveLength(0);
    await panel.getByRole('row').filter({ hasText: 'session-reference-1' }).getByRole('button', { name: remove, exact: true }).click();
    await dialog.getByRole('button', { name: language === 'en' ? 'Confirm' : 'Onayla', exact: true }).click();
    await expect(panel.getByRole('cell').filter({ hasText: language === 'en' ? 'Permanently deleted' : 'Kalıcı olarak silindi' })).toBeVisible();
    expect(booth.operations).toEqual([{ action: 'delete' }]);
    await panel.getByRole('button', { name: language === 'en' ? 'Next page' : 'Sonraki sayfa', exact: true }).click();
    await expect(panel.getByText('session-reference-3', { exact: true })).toBeVisible();
    expect(booth.unexpected).toEqual([]);
  });

  test(`Drive customer consent and pending cancellation at a narrow viewport (${language})`, async ({ page }, info) => {
    await page.setViewportSize({ width: 1871, height: 915 });
    const booth = await mockBooth(page);
    await page.goto('/session');
    if (language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
    await page.locator('.classic-choice-action').click();
    await page.getByRole('button', { name: language === 'en' ? 'Download on phone' : 'Telefona indir', exact: true }).click();
    await expect(page.locator('.phone-download-notice')).toBeVisible();
    expect(booth.operations).toHaveLength(0);
    const createLabel = language === 'en' ? 'Create QR' : 'QR oluştur';
    const create = page.getByRole('button', { name: createLabel, exact: true });
    const notNow = page.getByRole('button', { name: language === 'en' ? 'Not now' : 'Şimdi değil', exact: true });
    const checkDesktopRow = async (qrLabel: string) => {
      const download = await page.getByRole('link', { name: language === 'en' ? 'Download photo' : 'Fotoğrafı indir', exact: true }).boundingBox();
      const qr = await page.getByRole('button', { name: qrLabel, exact: true }).boundingBox();
      const print = await page.getByRole('button', { name: language === 'en' ? 'Print' : 'Yazdır', exact: true }).boundingBox();
      expect(download).not.toBeNull(); expect(qr).not.toBeNull(); expect(print).not.toBeNull();
      expect(qr!.y).toBeCloseTo(download!.y, 0); expect(print!.y).toBeCloseTo(qr!.y, 0);
      expect(print!.x).toBeGreaterThan(qr!.x);
      expect((await create.boundingBox())!.width).toBeGreaterThan((await notNow.boundingBox())!.width);
    };
    await checkDesktopRow(language === 'en' ? 'Download on phone' : 'Telefona indir');
    await page.locator('app-creative-studio .result-actions').screenshot({ path: info.outputPath('qr-actions-desktop-' + language + '.png') });
    await page.setViewportSize({ width: 430, height: 932 });
    expect((await create.boundingBox())!.width).toBeGreaterThan((await notNow.boundingBox())!.width);
    await page.screenshot({ path: info.outputPath('qr-customer-notice-' + language + '.png'), fullPage: true });
    await create.click();
    await expect(page.locator('.phone-download img')).toBeVisible();
    expect(booth.operations).toEqual([{ asset_id: 'selected-photo', kind: 'original', drive_consent: true }]);
    await expect(page.locator('.phone-download')).not.toContainText(language === 'en' ? 'Expires at' : 'Son kullanma');
    await expect(page.locator('.session-end-note')).toContainText('Drive');
    await expect(page.locator('.session-end-note')).not.toContainText(language === 'en' ? 'expire' : 'anında');
    await page.setViewportSize({ width: 1871, height: 915 });
    const newQRLabel = language === 'en' ? 'New QR code' : 'Yeni QR kodu';
    await page.getByRole('button', { name: newQRLabel, exact: true }).click();
    await expect(page.locator('.phone-download-notice')).toBeVisible();
    await checkDesktopRow(newQRLabel);
    await notNow.click();
    expect(booth.operations).toHaveLength(1);
    await page.locator('.session-cancel').click();
    await expect(page.getByText(language === 'en' ? /Deletion of its Drive photos is pending/ : /Drive fotoğraflarının silinmesi bekleniyor/)).toBeVisible();
    expect(booth.unexpected).toEqual([]);
  });
}

test('Drive errors do not display a QR or silently use a LAN URL', async ({ page }) => {
  const booth = await mockBooth(page, { failUpload: true });
  await page.goto('/session'); await page.locator('.classic-choice-action').click();
  await page.getByRole('button', { name: 'Download on phone', exact: true }).click();
  await page.getByRole('button', { name: 'Create QR', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Google Drive could not be reached');
  await expect(page.locator('.phone-download img')).toHaveCount(0);
  expect(booth.operations).toHaveLength(1); expect(booth.unexpected).toEqual([]);
});
