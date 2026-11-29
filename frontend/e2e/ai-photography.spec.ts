import { createHash, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('consents, generates mock results, returns to Classic and restores capped results', async ({ page, baseURL }, testInfo) => {
  test.skip(process.env['PHOTOBOOTH_AI_MOCK_E2E'] !== '1', 'Requires an isolated server with Mock and a sample capture.');
  test.setTimeout(90_000);
  const photos = '/api/sessions/current/photos';
  const external: string[] = [];
  const generations: Record<string, unknown>[] = [];
  await page.route('**/*', async route => {
    if (!['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname)) {
      external.push(route.request().url());
      await route.abort();
    } else await route.continue();
  });
  page.on('request', request => {
    if (new URL(request.url()).pathname === photos + '/ai' && request.method() === 'POST') {
      generations.push(request.postDataJSON());
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Single photo', exact: true }).click();
  await expect(page).toHaveURL('/session');
  const capture = await page.request.post(photos, { headers: { 'X-Booth-Request': '1', Origin: baseURL! },
    data: { request_id: randomUUID() } });
  expect(capture.status()).toBe(201);
  const source = await capture.json();
  const original = await page.request.get(`${photos}/${source.id}/download`).then(response => response.body());
  const hash = createHash('sha256').update(original).digest('hex');
  await page.reload();
  await expect(page.locator('app-creative-studio .photo-stage img')).toHaveAttribute('src', `${photos}/${source.id}/preview`);
  await page.getByRole('button', { name: 'AI photography', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Before you use AI' })).toBeVisible();
  expect(generations).toHaveLength(0);
  await expect(page.getByRole('button', { name: 'Agree and choose a theme' })).toBeDisabled();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Agree and choose a theme' }).click();
  await page.getByRole('group', { name: 'Choose a theme' }).getByRole('button', { name: 'Scientist', exact: true }).click();
  await expect.poll(() => page.locator('.ai-themes img').evaluateAll(images =>
    images.every(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('ai-themes-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: 'Create AI photo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Up to 120 seconds' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to original / Classic' }).click();
  await expect(page.locator('app-creative-studio .photo-stage img')).toBeVisible();
  await page.getByRole('button', { name: 'AI photography', exact: true }).click();
  const image = page.getByAltText('Your AI photo', { exact: true });
  await expect(image).toBeVisible();
  const firstResult = await image.getAttribute('src');
  expect(generations[0]).toMatchObject({ asset_id: source.id, consent: true, theme_id: 'scientist' });
  const results = page.getByRole('group', { name: 'Your generated photos' });
  for (const count of [2, 3]) {
    await page.getByRole('button', { name: 'Generate again', exact: true }).click();
    await expect(results.getByRole('button')).toHaveCount(count);
    if (count === 3) await expect(page.getByRole('button', { name: 'Generate again', exact: true })).toBeDisabled();
    else await expect(page.getByRole('button', { name: 'Generate again', exact: true })).toBeEnabled();
  }
  expect(generations).toHaveLength(3);
  expect(new Set(generations.map(body => body['request_id'])).size).toBe(3);
  await results.getByRole('button').first().click();
  await expect(image).toHaveAttribute('src', firstResult!);
  const unchanged = await page.request.get(`${photos}/${source.id}/download`).then(response => response.body());
  expect(createHash('sha256').update(unchanged).digest('hex')).toBe(hash);
  await page.reload();
  await page.getByRole('button', { name: 'AI photography', exact: true }).click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Agree and choose a theme' }).click();
  await expect(results.getByRole('button')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Generate again', exact: true })).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Türkçe' }).click();
  await expect(page.getByRole('heading', { name: 'Bir tema seçin' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: testInfo.outputPath('ai-results-mobile-tr.png'), fullPage: true });
  expect(external).toEqual([]);
  expect(generations).toHaveLength(3);
  await page.getByRole('button', { name: 'Oturumu bitir', exact: true }).click();
});
