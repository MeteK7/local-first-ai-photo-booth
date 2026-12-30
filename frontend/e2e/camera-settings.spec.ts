import { expect, test } from '@playwright/test';

test('camera selection, recovery feedback and translations work on desktop and mobile', async ({ page }) => {
  // Mock only API responses so this UI check never changes a live booth's mode.
  let mode = 'auto';
  let active: string | null = 'logitech';
  let failedSave = false;
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === '/api/admin/kiosk/status') return route.fulfill({ json: { enabled: true, locked: false,
      idle_minutes: 10, expires_at: new Date(Date.now() + 600000).toISOString(), os_enforcement: 'deployment_required' } });
    if (path === '/api/admin/kiosk/activity') return route.fulfill({ status: 204 });
    if (path === '/api/health/ready') return route.fulfill({ json: { database: 'ready', storage: 'ready' } });
    if (path === '/api/admin/printer/settings') return route.fulfill({ json: { printer: null, capabilities: null } });
    if (path === '/api/admin/qr/settings') return route.fulfill({ json: { mode: 'local', active_session: false,
      pending_cancellations: 0, connection: { state: 'disconnected' } } });
    if (path === '/api/admin/qr/photos') return route.fulfill({ json: { items: [], total: 0, page: 1, page_size: 20 } });
    if (path === '/api/admin/overview') {
      return route.fulfill({ json: { username: 'camera-test', database: 'ready', camera: 'ready', storage: 'isolated UI test', sessions: [] } });
    }
    if (path === '/api/admin/camera/settings') {
      if (request.method() === 'PUT') {
        if (failedSave) return route.fulfill({ status: 503, json: { messages: [{ key: 'admin.cameraSettings.saveFailed' }] } });
        mode = request.postDataJSON().mode;
        active = mode === 'nikon' ? null : 'logitech';
      }
      return route.fulfill({ json: { mode, active_camera: active, state: active ? 'ready' : 'unavailable',
        model: active === 'nikon' ? 'Nikon D5600' : 'Logitech HD Webcam C270', messages: [] } });
    }
    return route.fulfill({ json: { enabled: false, active_session: false, mode: 'simulate', delay: 0,
      outcome: 'success', replay_entries: 0, replay_results: [] } });
  });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/admin');
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await page.getByRole('tab', { name: 'Devices', exact: true }).click();
  const camera = page.locator('app-camera-settings');
  await expect(camera.getByRole('heading', { name: 'Camera Settings' })).toBeVisible();
  await expect(camera.getByRole('radio', { name: /^Auto/ })).toBeChecked();
  await expect(camera.getByText('Using the Logitech backup.', { exact: false })).toBeVisible();
  await camera.getByRole('radio', { name: /^Nikon/ }).check();
  await expect(camera.getByText('Camera selection saved.', { exact: false })).toBeVisible();
  await expect(camera.getByText('The selected camera is not ready.', { exact: false })).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: 'Devices', exact: true }).click();
  await expect(camera.getByRole('radio', { name: /^Nikon/ })).toBeChecked();
  failedSave = true;
  await camera.getByRole('radio', { name: /^Logitech/ }).click();
  await expect(camera.getByRole('alert')).toContainText('could not be saved');
  await expect(camera.getByRole('radio', { name: /^Nikon/ })).toBeChecked();
  failedSave = false;
  await camera.getByRole('radio', { name: /^Auto/ }).check();
  await expect(camera.getByText('Camera selection saved.', { exact: false })).toBeVisible();
  active = 'nikon';
  await expect(camera.getByText(/Active camera: Nikon D5600/)).toBeVisible({ timeout: 7000 });
  await page.screenshot({ path: '../.tools/camera-settings-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
  await expect(camera.getByRole('heading', { name: 'Kamera Ayarları' })).toBeVisible();
  await expect(camera.getByRole('radio', { name: /^Otomatik/ })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: '../.tools/camera-settings-mobile-tr.png', fullPage: true });
  expect(errors).toEqual([]);
});
