import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, Page, test } from '@playwright/test';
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
const composition = { size: '6 × 4 in', width: 720, height: 480,
  frames: Object.fromEntries([2,3,4,5,6].map(count => [count, Array.from({ length: count }, (_,index) => [index * 720 / count, 0, 720 / count, 480] as [number, number, number, number])])) };
const catalog: MultiPhotoCatalog = {
  default_plan: { experience: 'signature-strip', version: 1, layout: 'vertical', count: 3 }, counts: [2, 3, 4, 5, 6],
  layouts: [
    { id: 'vertical', name: '', size: '2 × 6 in', width: 240, height: 720 },
    { id: 'horizontal', name: '', size: '6 × 2 in', width: 720, height: 240 },
    { id: 'grid', name: '', size: '6 × 4 in', width: 720, height: 480 },
  ].map(layout => ({ ...layout, id: layout.id as 'vertical' | 'horizontal' | 'grid',
    frames: Object.fromEntries([2,3,4,5,6].map(count => [count, Array.from({ length: count }, (_,index) => [0, index * layout.height / count, layout.width, layout.height / count] as [number, number, number, number])])) })),
  new_year: templates,
  creative: [
    { default_plan: { experience: 'between-frames', version: 1, count: 2, guided: true }, name: '', description: '', counts: [2,3], composition },
    { default_plan: { experience: 'motion-study', version: 1, layout: 'contact-stack', count: 4 }, name: '', description: '', counts: [4], composition },
    { default_plan: { experience: 'mini-scene', version: 1, count: 4 }, name: '', description: '', counts: [4], composition },
  ],
  motion_layouts: ['contact-stack', 'match-cut', 'ascending-cut'].map(id => ({
    id: id as 'contact-stack' | 'match-cut' | 'ascending-cut', name: '', description: '',
    counts: id === 'ascending-cut' ? [4, 5, 6] : [4],
    previews: Object.fromEntries((id === 'ascending-cut' ? [4, 5, 6] : [4]).map(count => [count, `/api/motion/${id}/${count}.jpg`])),
  })),
};

async function mockCatalog(page: Page) {
  const unexpected: string[] = [], starts: unknown[] = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) { unexpected.push(url.href); return route.abort(); }
    return route.continue();
  });
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === '/api/admin/kiosk/status') return route.fulfill({ json: { enabled: true, locked: true, idle_minutes: 10, expires_at: null, os_enforcement: 'deployment_required' } });
    if (path === '/api/developer/status') return route.fulfill({ json: { enabled: false, mode: 'simulate' } });
    if (path === '/api/sessions/current') return route.fulfill({ json: null });
    if (path === '/api/sessions/multi-photo-studio') return route.fulfill({ json: catalog });
    if (path === '/api/grid-portrait.jpg' || path === '/api/grid-landscape.jpg' || path.startsWith('/api/motion/')) {
      return route.fulfill({ contentType: 'image/jpeg', body: path.includes('portrait') ? portrait : landscape });
    }
    if (path === '/api/sessions' && request.method() === 'POST') {
      starts.push(request.postDataJSON()); return route.fulfill({ status: 201, json: { id: 'layout-session' } });
    }
    unexpected.push(path); return route.abort();
  });
  return { unexpected, starts };
}

test('Signature Strip and creative geometry fill the preview without stretching or losing controls', async ({ page }) => {
  const booth = await mockCatalog(page);
  await page.setViewportSize({ width: 1280, height: 720 }); await page.goto('/multi-photo-studio');
  const preview = page.locator('.multi-photo-stage');
  const counts = page.getByRole('group', { name: 'Number of photos' });
  await counts.getByRole('button', { name: '6', exact: true }).click();
  const layouts = page.getByRole('group', { name: 'Layout' });
  for (const [name, ratio] of [['Vertical', 1 / 3], ['Horizontal', 3], ['Grid', 1.5]] as const) {
    await layouts.getByRole('button', { name: new RegExp('^' + name) }).click();
    await expect(preview.locator('.multi-photo-cell')).toHaveCount(6);
    const sheet = await preview.locator('.multi-photo-sheet').boundingBox(), stage = await preview.boundingBox();
    expect(sheet!.width / sheet!.height).toBeCloseTo(ratio, 2);
    expect(sheet!.width).toBeLessThanOrEqual(stage!.width + 1); expect(sheet!.height).toBeLessThanOrEqual(stage!.height + 1);
    expect(sheet!.height).toBeGreaterThan(60);
  }
  const creative = page.getByRole('group', { name: 'Creative Collection' });
  await creative.getByRole('button', { name: 'Between Frames' }).click();
  await counts.getByRole('button', { name: '3', exact: true }).click();
  await page.getByLabel('Show pose prompts').uncheck();
  await expect(preview.locator('.multi-photo-cell')).toHaveCount(3);
  await creative.getByRole('button', { name: 'Mini Scene' }).click();
  await expect(preview.locator('.multi-photo-cell')).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(720);
  expect(booth.unexpected).toEqual([]);
});

for (const screen of [
  { width: 3840, height: 2160, language: 'en' },
  { width: 1920, height: 1080, language: 'en' }, { width: 1476, height: 900, language: 'en' },
  { width: 1366, height: 768, language: 'tr' }, { width: 1080, height: 1920, language: 'tr' },
  { width: 1000, height: 700, language: 'en' },
  { width: 390, height: 844, language: 'en' },
]) {
  test(`Multi Photo New Year grid aligns with collection controls at ${screen.width}×${screen.height}`, async ({ page }, testInfo) => {
    const { unexpected } = await mockCatalog(page);
    await page.setViewportSize(screen); await page.goto('/multi-photo-studio');
    if (screen.language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
    const toggle = page.locator('[aria-controls="multi-new-year-options"]');
    await toggle.click();
    const cards = page.locator('.multi-new-year-template');
    await expect(cards).toHaveCount(13);
    await expect.poll(() => cards.locator('img').evaluateAll(images => images.every(image => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
    const edges = await page.locator('.multi-photo').evaluate(studio => {
      const controls = studio.querySelector('.multi-photo-catalog')!;
      const bounds = controls.getBoundingClientRect(), padding = getComputedStyle(controls);
      const boxes = Array.from(studio.querySelectorAll('.multi-new-year-template')).map(card => card.getBoundingClientRect());
      const row = boxes.filter(box => Math.abs(box.top - boxes[0].top) < 1);
      const preview = studio.querySelector('.multi-photo-preview')!.getBoundingClientRect();
      const selection = studio.querySelector('.multi-photo-selection')!.getBoundingClientRect();
      const navigation = studio.querySelector('.multi-photo-actions')!.getBoundingClientRect();
      const back = studio.querySelector('.multi-photo-actions a')!.getBoundingClientRect();
      const next = studio.querySelector('.multi-photo-actions button')!.getBoundingClientRect();
      return { leftGap: row[0].left - bounds.left - parseFloat(padding.paddingLeft),
        rightGap: bounds.left + controls.clientWidth - parseFloat(padding.paddingRight) - row.at(-1)!.right,
        widths: row.map(box => box.width), scrollWidth: document.documentElement.scrollWidth,
        pageHeight: document.documentElement.scrollHeight, selectionRight: selection.right, selectionWidth: selection.width,
        previewLeft: preview.left, previewTop: preview.top, previewWidth: preview.width,
        navigationBottom: navigation.bottom, backRight: back.right, nextLeft: next.left, topDifference: Math.abs(back.top - next.top) };
    });
    expect(Math.abs(edges.leftGap)).toBeLessThanOrEqual(1); expect(Math.abs(edges.rightGap)).toBeLessThanOrEqual(1);
    expect(Math.max(...edges.widths) - Math.min(...edges.widths)).toBeLessThanOrEqual(1);
    expect(edges.scrollWidth).toBe(screen.width);
    expect(edges.backRight).toBeLessThan(edges.nextLeft);
    expect(edges.topDifference).toBeLessThanOrEqual(1);
    if (screen.width >= 1000) {
      expect(edges.pageHeight).toBeLessThanOrEqual(screen.height + 1);
      expect(edges.selectionRight).toBeLessThan(edges.previewLeft);
      expect(edges.selectionWidth).toBeCloseTo(edges.previewWidth, 0);
      expect(edges.navigationBottom).toBeLessThanOrEqual(screen.height);
      await page.locator('.multi-photo-catalog').evaluate(element => element.scrollTop = element.scrollHeight);
      const afterScroll = await page.locator('.multi-photo-preview').boundingBox();
      expect(afterScroll!.y).toBeCloseTo(edges.previewTop, 0);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    }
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

for (const language of ['en', 'tr']) {
  test(`every Motion Study layout remains selectable with the correct count and camera handoff (${language})`, async ({ page }, info) => {
    const booth = await mockCatalog(page);
    await page.setViewportSize({ width: 1366, height: 768 }); await page.goto('/multi-photo-studio');
    if (language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
    await page.getByRole('group', { name: language === 'en' ? 'Creative Collection' : 'Yaratıcı Koleksiyon' })
      .getByRole('button', { name: language === 'en' ? 'Motion Study' : 'Hareket Etüdü' }).click();
    const layouts = page.locator('.multi-motion-template');
    await expect(layouts).toHaveCount(3);
    await expect.poll(() => layouts.locator('img').evaluateAll(images => images.every(image => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
    for (let index = 0; index < 3; index++) {
      await layouts.nth(index).click();
      await expect(layouts.nth(index)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.multi-photo-stage img')).toHaveAttribute('src', new RegExp(`/api/motion/${catalog.motion_layouts![index].id}/4.jpg`));
    }
    await page.getByRole('group', { name: language === 'en' ? 'Number of photos' : 'Fotoğraf sayısı' }).getByRole('button', { name: '6', exact: true }).click();
    await expect(page.locator('.multi-photo-stage img')).toHaveAttribute('src', new RegExp('/ascending-cut/6.jpg'));
    await expect(layouts.nth(0).locator('img')).toHaveAttribute('src', new RegExp('/contact-stack/4.jpg'));
    const geometry = await page.locator('.multi-photo-preview').evaluate(element => ({
      height: document.documentElement.scrollHeight,
      bottom: element.querySelector('.multi-photo-actions')!.getBoundingClientRect().bottom,
    }));
    expect(geometry.height).toBeLessThanOrEqual(768); expect(geometry.bottom).toBeLessThanOrEqual(768);
    await page.screenshot({ path: info.outputPath(`motion-study-columns-${language}.png`) });
    await page.locator('.multi-photo-actions button').click();
    await expect(page).toHaveURL('/session');
    expect(booth.starts).toEqual([{ experience: 'filmstrip', multi_photo_plan: { experience: 'motion-study', version: 1, layout: 'ascending-cut', count: 6 } }]);
    expect(booth.unexpected).toEqual([]);
  });
}
