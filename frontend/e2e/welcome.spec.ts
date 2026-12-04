import { expect, test } from '@playwright/test';

test('illustrated welcome cards fit kiosk sizes and translate without starting a session', async ({ page }, testInfo) => {
  const starts: unknown[] = [];
  await page.route('**/api/**', route => {
    if (route.request().method() === 'POST') starts.push(route.request().postDataJSON());
    return route.fulfill({ json: { enabled: false } });
  });
  await page.goto('/');
  for (const viewport of [{ width: 1628, height: 877 }, { width: 1366, height: 768 },
    { width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 390, height: 844 }, { width: 320, height: 740 }]) {
    await page.setViewportSize(viewport);
    for (const language of ['English', 'Türkçe']) {
      await page.getByRole('button', { name: language, exact: true }).click();
      const cards = page.locator('.welcome-card');
      await expect(cards).toHaveCount(2);
      await expect(page.getByRole('button', { name: language === 'English' ? 'Single photo' : 'Tek fotoğraf', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: language === 'English' ? 'Multi-Photo Studio' : 'Çoklu Fotoğraf Stüdyosu', exact: true })).toHaveAttribute('href', '/multi-photo-studio');
      await expect.poll(() => page.locator('.welcome-illustration').evaluateAll(images => images.every(image =>
        (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
      const sizes = await cards.evaluateAll(elements => elements.map(element => {
        const bounds = element.getBoundingClientRect();
        return { width: bounds.width, height: bounds.height, bottom: bounds.bottom, y: bounds.y };
      }));
      expect(sizes.every(size => size.width >= 200 && size.height >= 230)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      if (viewport.width > viewport.height) expect(Math.max(...sizes.map(size => size.bottom))).toBeLessThanOrEqual(viewport.height);
      await page.screenshot({ path: testInfo.outputPath(`welcome-${viewport.width}-${language === 'English' ? 'en' : 'tr'}.png`), fullPage: true });
    }
  }
  expect(starts).toEqual([]);
});

test('tapping the single-photo illustration starts the existing single-photo flow once', async ({ page }) => {
  const starts: unknown[] = [];
  await page.route('**/api/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === '/api/sessions' && request.method() === 'POST') {
      starts.push(request.postDataJSON());
      return route.fulfill({ status: 201, json: { id: 'welcome-test', experience: 'single' } });
    }
    if (path === '/api/sessions/current') return route.fulfill({ json: { id: 'welcome-test', experience: 'single' } });
    if (path.endsWith('/latest')) return route.fulfill({ json: null });
    return route.fulfill({ json: { enabled: false, state: 'unavailable', capture: false, live_view: false } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Single photo', exact: true }).locator('img').click();
  await expect(page).toHaveURL('/session');
  expect(starts).toEqual([{ experience: 'single' }]);
});

test('the multi-photo card supports keyboard navigation and single-photo errors remain retryable', async ({ page }) => {
  let starts = 0;
  await page.route('**/api/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === '/api/sessions' && request.method() === 'POST') {
      starts++;
      return route.fulfill({ status: 503, json: { messages: [{ key: 'messages.boothUnavailable' }] } });
    }
    if (path === '/api/sessions/current') return route.fulfill({ json: null });
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto('/');
  const single = page.getByRole('button', { name: 'Single photo', exact: true });
  await single.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(single).toBeEnabled();
  await single.click();
  await expect.poll(() => starts).toBe(2);
  const multi = page.getByRole('link', { name: 'Multi-Photo Studio', exact: true });
  await multi.focus(); await multi.press('Enter');
  await expect(page).toHaveURL('/multi-photo-studio');
  expect(starts).toBe(2);
});
