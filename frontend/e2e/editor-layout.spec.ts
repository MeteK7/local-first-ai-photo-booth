import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, Page, test } from '@playwright/test';
import type { CreativeTreatment } from '../src/app/shared/api';

const photos = '/api/sessions/current/photos';
const sample = readFileSync(resolve('e2e/fixtures/fictional-customer.jpg'));
const frames: CreativeTreatment[] = Array.from({ length: 24 }, (_, index) => ({
  id: `layout-frame-${index}`, name: `Frame ${index + 1}`, description: 'Selected frame description.',
  category: 'new-year-frame', preview: '/assets/ai-examples/new-year.webp',
  preview_width: index < 12 ? 1200 : 1800, preview_height: index < 12 ? 1800 : 1200,
  result: { id: `layout-result-${index}`, kind: 'creative', state: 'completed', detail: '' },
}));

async function mockEditor(page: Page) {
  const deliveries: { action: string; body: unknown }[] = [], unexpected: string[] = [];
  await page.route('**/*', async route => {
    if (!['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname)) {
      unexpected.push(route.request().url()); return route.abort();
    }
    return route.continue();
  });
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === '/api/admin/kiosk/status') return route.fulfill({ json: { enabled: true, locked: true, idle_minutes: 10, expires_at: null, os_enforcement: 'deployment_required' } });
    if (path === '/api/developer/status') return route.fulfill({ json: { enabled: false } });
    if (path === '/api/sessions/current') return route.fulfill({ json: { id: 'layout-session', state: 'active', experience: 'single' } });
    if (path === photos + '/latest') return route.fulfill({ json: { id: 'original', width: 1200, height: 1800, byte_size: sample.length } });
    if (path === photos + '/creative') return route.fulfill({ json: frames });
    if (path === photos + '/creative/prepare') return route.fulfill({ json: [] });
    if (path === photos + '/ai') return route.fulfill({ json: { enabled: true, provider: 'mock', remaining: 3,
      daily_remaining: 100, consent_version: 'test', timeout_seconds: 120, themes: [], jobs: [] } });
    if (path.endsWith('/preview')) return route.fulfill({ contentType: 'image/jpeg', body: sample });
    if (path === photos + '/phone-links/settings') return route.fulfill({ json: { provider: 'local', available: true, test_uploads_allowed: true } });
    if (path === photos + '/phone-links') {
      deliveries.push({ action: 'qr', body: request.postDataJSON() });
      return route.fulfill({ json: { url: 'http://127.0.0.1/download/test',
        qr_image: 'data:image/jpeg;base64,' + sample.toString('base64'), expires_at: new Date(Date.now() + 60_000).toISOString() } });
    }
    if (path === photos + '/print-jobs') {
      if (request.method() === 'GET') return route.fulfill({ json: null });
      deliveries.push({ action: 'print', body: request.postDataJSON() });
      return route.fulfill({ json: { id: 'layout-print', state: 'completed', messages: [{ key: 'messages.print.completed' }] } });
    }
    unexpected.push(path); return route.abort();
  });
  return { deliveries, unexpected };
}

for (const screen of [
  { width: 1871, height: 915, language: 'en' },
  { width: 1920, height: 1080, language: 'en' },
  { width: 1476, height: 900, language: 'en' },
  { width: 1366, height: 768, language: 'tr' },
  { width: 1000, height: 700, language: 'en' },
  { width: 1080, height: 1920, language: 'tr' },
  { width: 900, height: 1000, language: 'en' },
  { width: 390, height: 844, language: 'tr' },
]) {
  test(`frame catalog scrolls independently from preview at ${screen.width}×${screen.height} ${screen.language}`, async ({ page }) => {
    const booth = await mockEditor(page);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize(screen); await page.goto('/session');
    if (screen.language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
    await page.locator('.classic-choice-action').click();
    await expect(page.locator('.session-header')).toBeHidden();
    const catalog = page.locator('.studio-catalog'), preview = page.locator('.studio-preview');
    await catalog.locator('.new-year-frame-button').click();
    const cards = catalog.locator('.studio-frame-template');
    await expect(cards).toHaveCount(24);
    await expect(preview.locator('.photo-stage img')).toHaveAttribute('alt', 'Frame 1');
    const geometry = async () => page.evaluate(() => {
      const catalog = document.querySelector('.studio-catalog')!, preview = document.querySelector('.studio-preview')!;
      const left = catalog.getBoundingClientRect(), right = preview.getBoundingClientRect();
      const image = preview.querySelector('.photo-stage')!.getBoundingClientRect();
      const actions = preview.querySelector('.result-actions')!.getBoundingClientRect();
      return { left: { top: left.top, bottom: left.bottom, width: left.width, right: left.right, left: left.left },
        right: { top: right.top, bottom: right.bottom, width: right.width, left: right.left, right: right.right },
        imageTop: image.top, imageHeight: image.height, imageBottom: image.bottom,
        captionTop: preview.querySelector('.studio-caption h3')!.getBoundingClientRect().top,
        actionsTop: actions.top, actionsBottom: actions.bottom,
        scrollTop: catalog.scrollTop, catalogHeight: catalog.clientHeight, catalogScrollHeight: catalog.scrollHeight,
        pageY: window.scrollY, pageHeight: document.documentElement.scrollHeight, pageWidth: document.documentElement.scrollWidth };
    });
    const before = await geometry();
    expect(before.catalogScrollHeight).toBeGreaterThan(before.catalogHeight);
    expect(before.pageWidth).toBe(screen.width);
    expect(before.left.left).toBeLessThanOrEqual(48);
    expect(screen.width - before.right.right).toBeLessThanOrEqual(48);
    if (screen.width >= 1000) {
      const experience = await page.locator('.ai-preview').evaluate(nav => {
        const bounds = nav.getBoundingClientRect();
        return { top: bounds.top, bottom: bounds.bottom, left: bounds.left, right: bounds.right, buttons: Array.from(nav.querySelectorAll('button')).map(button => {
          const box = button.getBoundingClientRect();
          return { left: box.left, right: box.right, centerY: (box.top + box.bottom) / 2 };
        }) };
      });
      expect(experience.left).toBeCloseTo(before.left.left, 0);
      expect(experience.right).toBeCloseTo(before.left.right, 0);
      expect(experience.buttons).toHaveLength(3);
      for (const button of experience.buttons) {
        expect(button.left).toBeGreaterThanOrEqual(experience.left);
        expect(button.right).toBeLessThanOrEqual(experience.right);
        expect(button.centerY).toBeCloseTo(experience.buttons[0].centerY, 0);
      }
      expect(before.left.width).toBeCloseTo(before.right.width, 0);
      expect(before.right.top).toBeCloseTo(experience.top, 0);
      expect(before.captionTop).toBeLessThan(experience.bottom);
      expect(before.imageTop).toBeLessThan(before.left.top);
      expect(before.right.top).toBeLessThan(before.left.top);
      expect(before.right.bottom).toBeCloseTo(before.left.bottom, 0);
      expect(before.left.right).toBeLessThan(before.right.left);
      expect(before.pageHeight).toBeLessThanOrEqual(screen.height + 1);
      expect(before.actionsBottom).toBeLessThanOrEqual(screen.height);
      expect(before.imageHeight).toBeGreaterThan(100);
    } else {
      expect(before.right.top).toBeGreaterThanOrEqual(before.left.bottom);
    }
    if (screen.width === 1871) await page.screenshot({ path: '../.tools/editor-preview-raised.png' });
    await catalog.hover(); await page.mouse.wheel(0, 900);
    await expect.poll(async () => (await geometry()).scrollTop).toBeGreaterThan(before.scrollTop);
    const after = await geometry();
    expect(after.right.top).toBeCloseTo(before.right.top, 0);
    expect(after.pageY).toBe(before.pageY);
    if (screen.width >= 1000) {
      await catalog.evaluate(element => element.scrollTop = 0);
      await catalog.focus(); await page.keyboard.press('PageDown');
      await expect.poll(async () => (await geometry()).scrollTop).toBeGreaterThan(0);
      expect((await geometry()).right.top).toBeCloseTo(before.right.top, 0);
      expect((await geometry()).pageY).toBe(before.pageY);
    }
    await catalog.evaluate(element => element.scrollTop = element.scrollHeight);
    const last = cards.last(); await last.click();
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await expect(preview.locator('.photo-stage img')).toHaveAttribute('alt', 'Frame 24');
    await expect(preview.locator('a[download]')).toHaveAttribute('href', photos + '/creative/layout-result-23/download');
    const selected = await geometry();
    expect(selected.actionsTop).toBeGreaterThanOrEqual(selected.imageBottom);
    await preview.locator('.qr-icon').locator('..').click();
    await expect(preview.locator('.phone-download')).toBeVisible();
    if (screen.width >= 1000) {
      expect((await geometry()).imageHeight).toBeGreaterThan(60);
      expect((await geometry()).pageHeight).toBeLessThanOrEqual(screen.height + 1);
    }
    await preview.locator('.print-icon').locator('..').click();
    expect(booth.deliveries).toEqual([
      { action: 'qr', body: { asset_id: 'layout-result-23', kind: 'creative' } },
      { action: 'print', body: { asset_id: 'layout-result-23', kind: 'creative' } },
    ]);
    await page.screenshot({ path: `../.tools/editor-layout-${screen.width}-${screen.language}.png`, fullPage: true });
    expect(booth.unexpected).toEqual([]); expect(errors).toEqual([]);
  });
}
