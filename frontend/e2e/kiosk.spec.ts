import { expect, test } from '@playwright/test';

test('requires administrator authentication, keeps a visible mode banner and returns safely to the customer session', async ({ page }, info) => {
  let locked = true;
  let attempts = 0;
  const unexpected: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path === '/api/admin/kiosk/status') return json({ enabled: true, locked, idle_minutes: 10,
      expires_at: locked ? null : new Date(Date.now() + 600000).toISOString(), os_enforcement: 'deployment_required' });
    if (path === '/api/admin/kiosk/unlock') {
      attempts++;
      if (request.postDataJSON().password !== 'browser-test-password') return route.fulfill({ status: 401, json: { detail: 'The username or password is incorrect.' } });
      locked = false; return json({ username: 'test-operator' });
    }
    if (path === '/api/admin/kiosk/lock') { locked = true; return route.fulfill({ status: 204 }); }
    if (path === '/api/admin/kiosk/activity') return route.fulfill({ status: locked ? 401 : 204 });
    if (path === '/api/admin/overview') return locked ? route.fulfill({ status: 401, json: {} }) : json({
      username: 'test-operator', database: 'ready', storage: 'Isolated browser test', camera: 'unavailable', sessions: [] });
    if (path === '/api/admin/camera/settings') return json({ state: 'unavailable', mode: 'auto', active_camera: null, messages: [] });
    if (path === '/api/health/ready') return json({ database: 'ready', storage: 'ready' });
    if (path === '/api/admin/printer/settings') return json({ printer: null, capabilities: null });
    if (path === '/api/admin/qr/settings') return json({ mode: 'local', active_session: false, pending_cancellations: 0, connection: { state: 'not-authorized' } });
    if (path === '/api/admin/qr/photos') return json({ items: [], page: 1, page_size: 20, total: 0 });
    if (path === '/api/admin/developer') return json({ enabled: false, active_session: false, mode: 'simulate', replay_results: [] });
    if (path === '/api/developer/status') return json({ enabled: false, mode: 'simulate' });
    if (path === '/api/sessions/current') return json({ id: 'customer-session', experience: 'single', state: 'active' });
    if (path === '/api/camera/status') return json({ state: 'unavailable', capture: false, live_view: false });
    if (path === '/api/sessions/current/photos/latest') return json(null);
    unexpected.push(path); return route.abort();
  });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/admin');
  await expect(page.getByRole('status').filter({ hasText: 'Locked · Customer mode' })).toBeVisible();
  await expect(page.locator('app-camera-settings')).toHaveCount(0);
  const panel = page.locator('app-kiosk-controls');
  await panel.getByRole('button', { name: 'Unlock Kiosk', exact: true }).click();
  await page.getByLabel('Username', { exact: true }).fill('test-operator');
  await page.getByLabel('Password', { exact: true }).fill('incorrect');
  await panel.getByRole('button', { name: 'Unlock Kiosk', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('incorrect');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  await expect(page.locator('.kiosk-maintenance')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('kiosk-locked.png'), fullPage: true });
  await page.getByLabel('Password', { exact: true }).fill('browser-test-password');
  await panel.getByRole('button', { name: 'Unlock Kiosk', exact: true }).click();
  await expect(page.locator('.kiosk-maintenance')).toContainText('Unlocked · Administrator mode');
  await expect(page.getByRole('tab', { name: 'Overview', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Devices', exact: true }).click();
  await expect(page.locator('app-camera-settings')).toBeVisible();
  expect(attempts).toBe(2);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('browser-test-password');
  await page.screenshot({ path: info.outputPath('kiosk-maintenance.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
  await expect(page.locator('.kiosk-maintenance')).toContainText('Kilitsiz · Yönetici modu');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.locator('.kiosk-maintenance').getByRole('button').click();
  await expect(page).toHaveURL('/session');
  await expect(page.locator('.kiosk-maintenance')).toHaveCount(0);
  await page.goto('/admin');
  await expect(panel).toContainText('Kilitli · Müşteri modu');
  await expect(page.locator('app-camera-settings')).toHaveCount(0);
  await expect(page.getByLabel('Parola', { exact: true })).toHaveCount(0);
  expect(unexpected).toEqual([]);
  expect(errors).toEqual([]);
});
