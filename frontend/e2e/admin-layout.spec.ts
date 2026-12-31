import { expect, Page, test } from '@playwright/test';

const selection = { mode: 'bordered', media: null, quality: null, resolution: null, crop_x: 'center', crop_y: 'center' };
const capabilities = { driver: 'Photo printer driver', paper: '4 × 6', borderless: true, media: [{ id: 'photo', label: 'Photo paper' }],
  quality: [{ id: 'high', label: 'High' }], resolution: [{ id: '600', label: '600 dpi' }], native_profile: false };
const sessionId = '621482ab-a374-4e22-814e-88c88ef566d0';

async function mockAdmin(page: Page, warnings = false) {
  const unexpected: string[] = [], writes: string[] = [], errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    const json = (data: unknown) => route.fulfill({ json: data });
    if (request.method() !== 'GET' && path !== '/api/admin/kiosk/activity' && path !== '/api/admin/printer/options') writes.push(path);
    if (path === '/api/admin/kiosk/status') return json({ enabled: true, locked: false, idle_minutes: 10,
      expires_at: new Date(Date.now() + 600000).toISOString(), os_enforcement: 'deployment_required' });
    if (path === '/api/admin/kiosk/activity') return route.fulfill({ status: 204 });
    if (path === '/api/developer/status') return json({ enabled: warnings, mode: 'simulate' });
    if (path === '/api/admin/overview') return json({ username: 'operator', database: 'ready', camera: warnings ? 'unavailable' : 'ready', storage: 'C:\\PhotoBooth\\data', sessions: [] });
    if (path === '/api/health/ready') return route.fulfill({ status: warnings ? 503 : 200, json: { database: 'ready', storage: warnings ? 'unavailable' : 'ready' } });
    if (path === '/api/admin/camera/settings') return json({ mode: 'auto', active_camera: warnings ? null : 'nikon', state: warnings ? 'unavailable' : 'ready', model: 'Nikon D5600', capture: !warnings, live_view: true, messages: [] });
    if (path === '/api/admin/printer/settings') return json({ printer: 'EPSON Photo Printer', selection, capabilities: warnings ? null : capabilities, detail: null });
    if (path === '/api/admin/printer/options') return json(capabilities);
    if (path === '/api/admin/qr/settings') return json({ mode: 'google-drive', changed_at: null, active_session: false, allow_test_uploads: false,
      developer_enabled: false, pending_cancellations: 0, connection: { state: warnings ? 'error' : 'authorized', account: 'booth@example.invalid', checked_at: null, error: null, authorization_url: null } });
    if (path === '/api/admin/qr/photos') return json({ items: [], page: 1, page_size: 20, total: 0 });
    if (path === '/api/admin/developer') return json({ enabled: false, active_session: false, mode: 'simulate', delay: 5, outcome: 'success', real_printing: false,
      replay_entries: 0, replay_results: [], samples_folder: 'C:\\PhotoBooth\\samples', prints_folder: 'C:\\PhotoBooth\\test-prints' });
    if (path === '/api/admin/sessions') return json({ timezone: 'Europe/Istanbul', updated_at: '2026-12-18T11:00:00Z', experiences: ['single', 'filmstrip'],
      summary: { sessions: 7, captures: 12, single_captures: 5, multi_captures: 7, completed: 5, completion_rate: 71.4 },
      hourly: Array.from({ length: 24 }, (_, hour) => ({ hour, sessions: hour === 10 ? 3 : hour === 11 ? 4 : 0 })), peak_hours: [11], peak_count: 4,
      history: { page: 1, pages: 1, page_size: 5, total: 1, items: [{ id: sessionId, started_at: '2026-12-18T07:00:00Z', experience: 'single', captures: 1,
        status: 'completed', theme: { parts: [{ key: 'common.original' }], source: 'selected' } }] } });
    if (path === '/api/admin/sessions/' + sessionId) return json({ id: sessionId, started_at: '2026-12-18T07:00:00Z', experience: 'single', captures: 1, status: 'completed',
      theme: { parts: [{ key: 'common.original' }], source: 'selected' }, duration_seconds: 120, duration_is_limit: false, interface_locale: 'en', retakes: 0,
      final_images: 1, known_final_images: 1, timezone: 'Europe/Istanbul', outcomes: Object.fromEntries(['photography', 'ai', 'printing', 'qr', 'cloud'].map(name => [name, { state: 'not_requested', counts: {} }])) });
    unexpected.push(path); return route.abort();
  });
  return { unexpected, writes, errors };
}

test('organizes existing controls and preserves session filters and printer drafts without reloads', async ({ page }, info) => {
  const checks = await mockAdmin(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/admin');
  const overview = page.getByRole('tabpanel', { name: 'Overview', exact: true });
  await expect(overview.getByText('Driver available', { exact: true })).toBeVisible();
  await expect(page.locator('.admin-heading')).toBeVisible();
  await expect(overview.locator('.health-card')).toHaveCount(4);
  await expect(overview.locator('app-recent-sessions, .kpi-grid, .activity-chart')).toHaveCount(0);
  await expect(page.locator('app-developer-settings')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('admin-overview-landscape.png'), fullPage: true });

  let reloads = 0;
  page.on('request', request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) reloads++; });
  await page.getByRole('tab', { name: 'Sessions', exact: true }).click();
  await expect(page.locator('.admin-heading')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  const sessions = page.locator('app-recent-sessions');
  await expect(sessions.getByText('Number of customer sessions', { exact: true })).toBeVisible();
  await sessions.getByRole('combobox', { name: 'Date range', exact: true }).selectOption('last7');
  await sessions.getByRole('searchbox').fill('6214');
  await expect(sessions.getByRole('searchbox')).toHaveValue('6214');
  await sessions.getByRole('button', { name: 'Open details for session ' + sessionId }).click();
  await expect(sessions.getByRole('dialog')).toContainText('Session details');
  await sessions.getByRole('button', { name: 'Close session details', exact: true }).click();

  await page.getByRole('tab', { name: 'Devices', exact: true }).click();
  await expect(page.locator('.admin-heading')).toHaveCount(0);
  const printer = page.locator('app-printer-settings');
  await expect(page.locator('app-camera-settings')).toBeVisible();
  await printer.getByRole('combobox', { name: /^Print mode/ }).selectOption('borderless');
  await printer.getByRole('combobox', { name: /^Horizontal crop/ }).selectOption('end');
  await page.getByRole('tab', { name: 'Photo Delivery', exact: true }).click();
  await expect(page.locator('app-qr-downloads').getByRole('button', { name: 'Authorize or re-authorize Google', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Maintenance', exact: true }).click();
  await expect(page.locator('app-developer-settings')).toBeVisible();
  await expect(page.getByText('C:\\PhotoBooth\\data', { exact: true })).toBeVisible();
  await expect(page.locator('app-kiosk-controls')).toContainText('10 minutes');

  await page.getByRole('tab', { name: 'Devices', exact: true }).click();
  await expect(printer.getByRole('combobox', { name: /^Horizontal crop/ })).toHaveValue('end');
  await page.getByRole('tab', { name: 'Sessions', exact: true }).click();
  await expect(sessions.getByRole('combobox', { name: 'Date range', exact: true })).toHaveValue('last7');
  await expect(sessions.getByRole('searchbox')).toHaveValue('6214');
  await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Oturumlar', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(sessions.getByText('Müşteri oturumu sayısı', { exact: true })).toBeVisible();
  expect(reloads).toBe(0);
  expect(checks.unexpected).toEqual([]); expect(checks.writes).toEqual([]); expect(checks.errors).toEqual([]);
});

test('keeps tabs in a scrollable touch-sized row beneath the sticky header in portrait', async ({ page }, info) => {
  const checks = await mockAdmin(page);
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/admin');
  await expect(page.getByText('Driver available', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('admin-overview-portrait.png'), fullPage: true });
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole('tab', { name: 'Photo Delivery', exact: true }).click();
    await expect(page.locator('app-qr-downloads')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 700));
    await expect.poll(async () => page.locator('.admin-navigation').evaluate(nav => Math.abs(nav.getBoundingClientRect().top - document.querySelector('.site-header')!.getBoundingClientRect().bottom))).toBeLessThan(2);
    const geometry = await page.locator('.admin-tabs').evaluate(tabs => ({ scroll: tabs.scrollWidth, width: tabs.clientWidth,
      buttons: Array.from(tabs.querySelectorAll('button')).map(button => ({ y: button.getBoundingClientRect().y, height: button.getBoundingClientRect().height, width: button.getBoundingClientRect().width })) }));
    expect(new Set(geometry.buttons.map(button => Math.round(button.y))).size).toBe(1);
    expect(geometry.buttons.every(button => button.height >= 48 && button.width >= 100)).toBe(true);
    if (width === 390) expect(geometry.scroll).toBeGreaterThan(geometry.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByRole('tab', { name: 'Maintenance', exact: true }).click();
    await expect(page.locator('app-developer-settings')).toBeVisible();
    await expect(page.locator('.admin-heading')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  }
  await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Bakım', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('admin-maintenance-narrow-tr.png'), fullPage: true });
  expect(checks.unexpected).toEqual([]); expect(checks.errors).toEqual([]);
});

test('routes operational warnings to their settings and supports keyboard navigation', async ({ page }) => {
  const checks = await mockAdmin(page, true);
  await page.goto('/admin');
  await expect(page.locator('.attention-row')).toHaveCount(5);
  await page.locator('.attention-row').filter({ hasText: 'selected camera' }).getByRole('button', { name: 'Review' }).click();
  await expect(page.getByRole('tab', { name: 'Devices', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Devices', exact: true }).focus();
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'Maintenance', exact: true })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByRole('tab', { name: 'Overview', exact: true })).toBeFocused();
  await expect(page.locator('.admin-heading')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  expect(checks.unexpected).toEqual([]); expect(checks.errors).toEqual([]);
});
