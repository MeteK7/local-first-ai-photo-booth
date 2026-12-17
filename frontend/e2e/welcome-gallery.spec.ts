import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json:
    new URL(route.request().url()).pathname === '/api/sessions/current' ? null : { enabled: false } }));
});

test('the deck anticipates a shuffle, settles into a centered X, and pauses without starting a session', async ({ page }) => {
  const writes: string[] = [], errors: string[] = [];
  page.on('request', request => { if (request.method() === 'POST') writes.push(request.url()); });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const gallery = page.locator('app-welcome-gallery'), stack = gallery.locator('.photo-stack');
  await expect.poll(() => gallery.locator('.lane-photo').count()).toBeGreaterThan(0);
  await gallery.getByRole('button', { name: 'Pause', exact: true }).click();
  const original = await gallery.locator('.is-front strong').textContent();
  await gallery.getByRole('button', { name: 'Shuffle now' }).click();
  await expect(stack).toHaveAttribute('data-phase', 'anticipating');
  await expect(gallery.locator('.is-front strong')).toHaveText(original!);
  await expect(stack).toHaveAttribute('data-phase', 'shuffling');
  await expect(stack).toHaveAttribute('data-phase', 'idle');
  await expect(gallery.locator('.is-front strong')).not.toHaveText(original!);
  const centers = await gallery.locator('.sample-card').evaluateAll(cards => cards.map(card => {
    const bounds = card.getBoundingClientRect();
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  }));
  expect(Math.max(...centers.map(point => point.x)) - Math.min(...centers.map(point => point.x))).toBeLessThan(.1);
  expect(Math.max(...centers.map(point => point.y)) - Math.min(...centers.map(point => point.y))).toBeLessThan(.1);
  expect(await gallery.evaluate(element => element.getAnimations({ subtree: true }).every(animation =>
    animation.playState !== 'running'))).toBe(true);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('lane photos select a sample and in-flight animations stop when leaving the homepage', async ({ page }) => {
  const writes: string[] = [], errors: string[] = [];
  page.on('request', request => { if (request.method() === 'POST') writes.push(request.url()); });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const gallery = page.locator('app-welcome-gallery'), stack = gallery.locator('.photo-stack');
  await expect.poll(() => gallery.locator('.lane-photo').count()).toBeGreaterThan(0);
  const lanePhoto = gallery.locator('.lane-photo').first();
  await lanePhoto.hover({ force: true });
  const label = await lanePhoto.getAttribute('aria-label');
  await lanePhoto.click();
  await expect(stack).toHaveAttribute('data-phase', 'idle');
  await expect(gallery.locator('.is-front strong')).toHaveText(label!.replace(/^Show /, ''));
  const detachedStack = await stack.elementHandle();
  await gallery.getByRole('button', { name: 'Shuffle now' }).click();
  await expect(stack).toHaveAttribute('data-phase', 'anticipating');
  await page.getByRole('link', { name: 'Multi-Photo Studio', exact: true }).click();
  await expect(page).toHaveURL(/\/multi-photo-studio$/);
  await expect(gallery).toHaveCount(0);
  expect(await detachedStack!.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('reduced motion keeps the page still while manual selection and both languages remain available', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const gallery = page.locator('app-welcome-gallery');
  await expect(gallery.getByRole('button', { name: 'Motion paused' })).toBeDisabled();
  await expect(gallery.locator('.lane-photo')).toHaveCount(0);
  const original = await gallery.locator('.is-front strong').textContent();
  await gallery.getByRole('button', { name: 'Shuffle now' }).click();
  await expect(gallery.locator('.is-front strong')).not.toHaveText(original!);
  expect(await gallery.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
  await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
  await expect(gallery.getByRole('button', { name: 'Şimdi karıştır' })).toBeEnabled();
  await expect(gallery.locator('.gallery-label')).toHaveText('Örnek çalışmalar');
  await expect(gallery.locator('.is-front strong')).toHaveText('Süper kahraman');
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await expect(gallery.locator('.is-front strong')).toHaveText('Superhero');
});
