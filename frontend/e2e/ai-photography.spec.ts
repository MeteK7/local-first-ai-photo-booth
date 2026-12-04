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
  await expect(page.locator('.captured-photo img')).toHaveAttribute('src', `${photos}/${source.id}/preview`);
  await page.locator('.ai-choice-action').click();
  await expect(page.getByRole('heading', { name: 'Before we create your AI photo' })).toBeVisible();
  expect(generations).toHaveLength(0);
  await expect(page.getByRole('button', { name: 'Agree and choose a theme' })).toBeDisabled();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Agree and choose a theme' }).click();
  await page.getByRole('group', { name: 'Choose a theme' }).getByRole('button', { name: 'Scientist', exact: true }).click();
  await expect.poll(() => page.locator('.ai-themes img').evaluateAll(images =>
    images.every(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('ai-themes-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: 'Create my AI photo', exact: true }).click();
  await expect(page.locator('.colour-room').getByRole('status').filter({ hasText: 'Up to 120 seconds' })).toBeVisible();
  await page.locator('.colour-room').getByRole('button', { name: 'Back to Classic', exact: true }).click();
  await expect(page.locator('app-creative-studio .photo-stage img')).toBeVisible();
  await page.getByRole('button', { name: 'AI photography', exact: true }).click();
  const image = page.locator('.ai-panel .photo-stage img');
  await expect(image).toBeAttached();
  if (await page.locator('.colour-room').isVisible()) {
    await page.locator('.colour-room').getByRole('button', { name: 'Continue to my photo', exact: true }).click();
  }
  await expect(image).toBeVisible();
  const firstResult = await image.getAttribute('src');
  expect(generations[0]).toMatchObject({ asset_id: source.id, consent: true, theme_id: 'scientist' });
  const results = page.getByRole('group', { name: 'Your generated photos' });
  for (const count of [2, 3]) {
    await expect(page.locator('.ai-panel .ai-themes, .ai-panel select')).toHaveCount(0);
    await page.getByRole('button', { name: 'Create another AI photo', exact: true }).click();
    const gallery = page.locator('app-ai-lookbook'); await expect(gallery).toBeVisible();
    expect(generations).toHaveLength(count - 1);
    await expect(page.locator('.colour-room')).toHaveCount(0);
    const theme = count === 2 ? 'Astronaut' : 'Red-carpet look';
    await gallery.getByRole('button', { name: theme, exact: true }).click();
    await gallery.getByRole('combobox').selectOption(count === 2 ? '3:2' : '2:3');
    await expect(gallery.locator('.selection-summary strong')).toHaveText(theme);
    expect(generations).toHaveLength(count - 1);
    await gallery.getByRole('button', { name: 'Create my AI photo', exact: true }).click();
    await page.locator('.colour-room').getByRole('button', { name: 'Continue to my photo', exact: true }).click();
    await expect(results.getByRole('button')).toHaveCount(count);
    expect(generations[count - 1]).toMatchObject({ theme_id: count === 2 ? 'astronaut' : 'red-carpet', output_format: count === 2 ? '3:2' : '2:3' });
    if (count === 3) await expect(page.getByRole('button', { name: 'Create another AI photo', exact: true })).toBeDisabled();
    else await expect(page.getByRole('button', { name: 'Create another AI photo', exact: true })).toBeEnabled();
  }
  expect(generations).toHaveLength(3);
  expect(new Set(generations.map(body => body['request_id'])).size).toBe(3);
  await results.getByRole('button').first().click();
  await expect(image).toHaveAttribute('src', firstResult!);
  const unchanged = await page.request.get(`${photos}/${source.id}/download`).then(response => response.body());
  expect(createHash('sha256').update(unchanged).digest('hex')).toBe(hash);
  await page.reload();
  await page.locator('.ai-choice-action').click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Agree and choose a theme' }).click();
  await expect(results.getByRole('button')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Create another AI photo', exact: true })).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Türkçe' }).click();
  await expect(page.locator('.ai-panel .ai-themes, .ai-panel select')).toHaveCount(0);
  await expect(page.locator('.ai-panel h1')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: testInfo.outputPath('ai-results-mobile-tr.png'), fullPage: true });
  expect(external).toEqual([]);
  expect(generations).toHaveLength(3);
  await page.getByRole('button', { name: 'Oturumu bitir', exact: true }).click();
});
