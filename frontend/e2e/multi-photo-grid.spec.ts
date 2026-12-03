import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { MultiPhotoCatalog, NewYearChoice } from '../src/app/shared/api';

const portrait = readFileSync(resolve('e2e/fixtures/fictional-customer.jpg'));
const landscape = readFileSync(resolve('../backend/app/assets/motion-study-sample.jpg'));
const ids = ['midnight-memories', 'fresh-chapter', 'party-after-dark', 'sparkle-season', 'radiant-welcome',
  'hello-2027', 'welcome-celebration', 'champagne-cheers', 'new-years-eve',
  'glittering-welcome', 'burgundy-celebration', 'retro-confetti', 'aurora-celebration'];
const templates: NewYearChoice[] = ids.map((id, index) => ({
  id: id as NewYearChoice['id'], default_plan: { experience: 'new-year', version: id === 'party-after-dark' ? 2 : 1,
    template: id as NewYearChoice['id'], count: id === 'fresh-chapter' ? 5 : id === 'party-after-dark' ? 3 : 4 },
  preview: index < 9 ? '/api/grid-portrait.jpg' : '/api/grid-landscape.jpg',
  preview_width: index < 9 ? 480 : 720, preview_height: index < 9 ? 720 : 480,
  size: index < 9 ? '4 × 6 in' : '6 × 4 in',
}));
const composition = { size: '6 × 4 in', width: 720, height: 480, frames: { 4: [[0, 0, 720, 480] as [number, number, number, number]] } };
const catalog: MultiPhotoCatalog = {
  default_plan: { experience: 'signature-strip', version: 1, layout: 'vertical', count: 3 }, counts: [2, 3, 4, 5, 6], layouts: [], new_year: templates,
  creative: [
    { default_plan: { experience: 'between-frames', version: 1, count: 4, guided: true }, name: '', description: '', counts: [4], composition },
    { default_plan: { experience: 'motion-study', version: 1, layout: 'contact-stack', count: 4 }, name: '', description: '', counts: [4], composition },
    { default_plan: { experience: 'mini-scene', version: 1, count: 4 }, name: '', description: '', counts: [4], composition },
  ],
};

for (const screen of [
  { width: 3840, height: 2160, language: 'en' },
  { width: 1920, height: 1080, language: 'en' }, { width: 1476, height: 900, language: 'en' },
  { width: 1366, height: 768, language: 'tr' }, { width: 1080, height: 1920, language: 'tr' },
  { width: 390, height: 844, language: 'en' },
]) {
  test(`Multi Photo New Year grid aligns with collection controls at ${screen.width}×${screen.height}`, async ({ page }, testInfo) => {
    const unexpected: string[] = [];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (!['127.0.0.1', 'localhost'].includes(url.hostname)) { unexpected.push(url.href); return route.abort(); }
      return route.continue();
    });
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/admin/kiosk/status') return route.fulfill({ json: { enabled: true, locked: true, idle_minutes: 10, expires_at: null, os_enforcement: 'deployment_required' } });
      if (path === '/api/developer/status') return route.fulfill({ json: { enabled: false, mode: 'simulate' } });
      if (path === '/api/sessions/current') return route.fulfill({ json: null });
      if (path === '/api/sessions/multi-photo-studio') return route.fulfill({ json: catalog });
      if (path === '/api/grid-portrait.jpg' || path === '/api/grid-landscape.jpg') return route.fulfill({ contentType: 'image/jpeg', body: path.includes('portrait') ? portrait : landscape });
      unexpected.push(path); return route.abort();
    });
    await page.setViewportSize(screen); await page.goto('/multi-photo-studio');
    if (screen.language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
    const toggle = page.locator('[aria-controls="multi-new-year-options"]');
    await toggle.click();
    const cards = page.locator('.multi-new-year-template');
    await expect(cards).toHaveCount(13);
    await expect.poll(() => cards.locator('img').evaluateAll(images => images.every(image => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
    const edges = await page.locator('.multi-photo').evaluate(studio => {
      const controls = studio.querySelector('.multi-photo-collections')!.getBoundingClientRect();
      const boxes = Array.from(studio.querySelectorAll('.multi-new-year-template')).map(card => card.getBoundingClientRect());
      const row = boxes.filter(box => Math.abs(box.top - boxes[0].top) < 1);
      return { leftGap: row[0].left - controls.left, rightGap: controls.right - row.at(-1)!.right,
        widths: row.map(box => box.width), scrollWidth: document.documentElement.scrollWidth };
    });
    expect(Math.abs(edges.leftGap)).toBeLessThanOrEqual(1); expect(Math.abs(edges.rightGap)).toBeLessThanOrEqual(1);
    expect(Math.max(...edges.widths) - Math.min(...edges.widths)).toBeLessThanOrEqual(1);
    expect(edges.scrollWidth).toBe(screen.width);
    await cards.nth(2).click(); await expect(cards.nth(2)).toHaveAttribute('aria-pressed', 'true');
    await expect(cards.nth(2)).toContainText(screen.language === 'tr' ? '3 fotoğraf' : '3 photos');
    await expect(page.locator('.multi-photo-description')).toContainText(screen.language === 'tr' ? 'Üç fotoğraf' : 'Three photos');
    if (screen.width === 1920) await page.screenshot({ path: testInfo.outputPath('multi-new-year-aligned.png'), fullPage: true });
    await cards.nth(1).click(); await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'true');
    const preview = page.locator('.multi-new-year-preview'); await expect(preview).toHaveAttribute('src', templates[1].preview);
    await toggle.click(); await expect(cards).toHaveCount(0); await toggle.click();
    await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'true');
    expect(unexpected).toEqual([]);
  });
}
