import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const image = readFileSync(resolve('e2e/fixtures/fictional-customer.jpg'));
const photoBase = '/api/sessions/current/photos';

for (const source of ['sample', 'previous', 'imported']) {
  test(`developer ${source} enters the existing customer experience without a camera`, async ({ page }, testInfo) => {
    const requests: { path: string; body: unknown }[] = [], unexpected: string[] = [];
    let chosen = false;
    await page.route('**/api/**', async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (path === '/api/admin/kiosk/status') return route.fulfill({ json: { enabled: true, locked: true, idle_minutes: 10, expires_at: null, os_enforcement: 'deployment_required' } });
      const json = (body: unknown) => route.fulfill({ json: body });
      const photo = { id: 'selected-test-photo', width: 1200, height: 1800, source };
      if (path === '/api/developer/status') return json({ enabled: true, mode: 'simulate' });
      if (path === '/api/sessions/current') return json({ id: 'test-session', experience: 'single', is_test: true });
      if (path === '/api/camera/status') return json({ state: 'unavailable', capture: false, live_view: false });
      if (path === photoBase + '/latest') return json(chosen ? photo : null);
      if (path === '/api/sessions/current/developer/photos' && request.method() === 'GET') return json({
        samples: [{ id: 'portrait', name: 'portrait' }], previous: [{ id: 'previous-id', captured_at: new Date().toISOString(), width: 1200, height: 1800 }],
      });
      if (path === '/api/sessions/current/developer/photos' || path === '/api/sessions/current/developer/import') {
        requests.push({ path, body: source === 'imported' ? request.postDataBuffer()?.length : request.postDataJSON() }); chosen = true;
        return json(photo);
      }
      if (path.endsWith('/preview')) return route.fulfill({ contentType: 'image/jpeg', body: image });
      if (path === photoBase + '/creative') return json([]);
      if (path === photoBase + '/print-jobs') return json(null);
      if (path === photoBase + '/ai') return json({ enabled: true, reason: 'mock', provider: 'mock', themes: [{ id: 'astronaut', names: { en: 'Astronaut', tr: 'Astronot' }, thumbnail: '/assets/ai-examples/astronaut.webp' }], jobs: [], remaining: 0,
        daily_remaining: 0, test_mode: 'simulate', test_unlimited: true, test_notice: 'developer.simulateNotice', consent_version: 'test', timeout_seconds: 120 });
      unexpected.push(path); return route.abort();
    });
    await page.goto('/session');
    await expect(page.locator('app-developer-photo-source')).toBeVisible();
    if (source === 'sample') {
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.screenshot({ path: testInfo.outputPath('developer-photo-sources.png'), fullPage: true });
    }
    await page.getByRole('button', { name: 'Take photo', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Camera not connected');
    const panel = page.locator('app-developer-photo-source');
    if (source === 'imported') await panel.locator('input[type=file]').setInputFiles({ name: 'local-example.jpg', mimeType: 'image/jpeg', buffer: image });
    else {
      await panel.locator('select').nth(source === 'previous' ? 0 : 1).selectOption(source === 'previous' ? 'previous-id' : 'portrait');
      await panel.getByRole('button', { name: source === 'previous' ? 'Use previous capture' : 'Use sample photo', exact: true }).click();
    }
    await expect(page.locator('.experience-choice')).toBeVisible();
    await expect(page.locator('.ai-choice-action')).toBeEnabled();
    await expect(page.locator('.test-mode-badge')).toContainText(source === 'sample' ? 'Sample photo' : source === 'previous' ? 'Previous capture' : 'Imported');
    expect(requests).toHaveLength(1);
    if (source !== 'imported') expect(requests[0].body).toMatchObject({ source });
    await page.reload();
    await expect(page.locator('.experience-choice')).toBeVisible();
    await expect(page.locator('.test-mode-badge')).toContainText('TEST MODE');
    expect(unexpected).toEqual([]);
  });
}

test('Administration requires sign-in before showing the temporary test controls', async ({ page }, testInfo) => {
  let signedIn = false, enabled = false;
  let liveRemaining = 0, quotaResets = 0;
  const switches: unknown[] = [];
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path === '/api/developer/status') return json({ enabled, mode: 'live' });
    if (path === '/api/admin/kiosk/unlock') { signedIn = true; return json({}); }
    if (path === '/api/admin/kiosk/status') return json({ enabled: true, locked: !signedIn, idle_minutes: 10,
      expires_at: signedIn ? new Date(Date.now() + 600000).toISOString() : null, os_enforcement: 'deployment_required' });
    if (path === '/api/admin/kiosk/activity') return route.fulfill({ status: 204 });
    if (path === '/api/admin/overview') return signedIn ? json({ username: 'test-operator', database: 'ready', storage: 'local', camera: 'unavailable', sessions: [] }) : route.fulfill({ status: 401, json: {} });
    if (path === '/api/health/ready') return json({ database: 'ready', storage: 'ready' });
    if (path === '/api/admin/camera/settings') return json({ state: 'unavailable', mode: 'auto', active_camera: null, capture: false });
    if (path === '/api/admin/printer/settings') return json({ printer: null, capabilities: null });
    if (path === '/api/admin/qr/settings') return json({ mode: 'local', connection: { state: 'not-configured' } });
    if (path === '/api/admin/developer/live-quota/reset' && signedIn && request.method() === 'POST') {
      quotaResets++; liveRemaining = 10; return json({});
    }
    if (path === '/api/admin/developer' && signedIn) {
      if (request.method() === 'PUT') { const body = request.postDataJSON(); switches.push(body); enabled = body.enabled; }
      return json({ enabled, mode: 'live', delay: 5, outcome: 'success', real_printing: false, active_session: false,
        live_daily_cap: 10, live_daily_remaining: liveRemaining,
        replay_entries: 0, replay_results: [], samples_folder: 'local samples', prints_folder: 'local test prints' });
    }
    return route.abort();
  });
  await page.goto('/admin');
  await expect(page.locator('app-developer-settings')).toHaveCount(0);
  await page.getByRole('button', { name: 'Unlock Kiosk', exact: true }).click();
  await page.getByLabel('Username', { exact: true }).fill('test-operator');
  await page.getByLabel('Password', { exact: true }).fill('local-test-only-password');
  await page.getByRole('button', { name: 'Unlock Kiosk', exact: true }).click();
  const panel = page.locator('app-developer-settings');
  await page.getByRole('tab', { name: 'Maintenance', exact: true }).click();
  await expect(panel).toBeVisible();
  await expect(panel.locator('input[type=checkbox]').nth(1)).not.toBeChecked();
  await panel.locator('input[type=checkbox]').first().check();
  await expect(page.locator('.test-mode-badge')).toBeVisible();
  const reset = panel.getByRole('button', { name: 'Reset daily live test-call allowance', exact: true });
  await expect(panel).toContainText('Live test calls remaining today: 0');
  await reset.click();
  await expect(panel.getByRole('status')).toHaveText('Daily live test-call allowance reset.');
  await expect(panel).toContainText('Live test calls remaining today: 10');
  await expect(reset).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath('developer-settings.png'), fullPage: true });
  await panel.locator('input[type=checkbox]').first().uncheck();
  await expect(page.locator('.test-mode-badge')).toHaveCount(0);
  expect(switches).toEqual([{ enabled: true }, { enabled: false }]);
  expect(quotaResets).toBe(1);
});
