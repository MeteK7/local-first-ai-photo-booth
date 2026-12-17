import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, Page, test } from '@playwright/test';
import type { AIJob, CreativeTreatment } from '../src/app/shared/api';

const photos = '/api/sessions/current/photos';
const sample = readFileSync(resolve('..', 'backend/app/assets/motion-study-sample.jpg'));

/** All API routes are intercepted: these tests cannot reach a provider, camera or printer. */
async function mockBooth(page: Page, holdPreview = false, catalogOptions: Record<string, unknown> = {}, customerImage = sample, studioCatalog: CreativeTreatment[] = []) {
  let job: AIJob | undefined;
  let unavailable = false;
  let releaseImage!: () => void;
  const imageGate = new Promise<void>(done => releaseImage = done);
  if (!holdPreview) releaseImage();
  const generations: unknown[] = [], deliveries: { kind: string; body: unknown }[] = [], unexpected: string[] = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) { unexpected.push(url.href); await route.abort(); }
    else await route.continue();
  });
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === '/api/admin/kiosk/status') return route.fulfill({ json: { enabled: true, locked: true, idle_minutes: 10, expires_at: null, os_enforcement: 'deployment_required' } });
    const json = (value: unknown) => route.fulfill({ json: value });
    if (path === '/api/developer/status') return json({ enabled: Boolean(catalogOptions['test_mode']), pending_off: false, expires_at: null, mode: 'simulate' });
    if (path === '/api/sessions/current') return json({ id: 'mock-session', state: 'active', experience: 'single', is_test: Boolean(catalogOptions['test_mode']) });
    if (path === photos + '/latest') return json({ id: 'original', width: 3000, height: 2000, byte_size: sample.length, source: 'sample' });
    if (path === photos + '/creative') return json(studioCatalog);
    if (path === photos + '/creative/prepare') return json([]);
    if (studioCatalog.length && path.startsWith(photos + '/creative/') && path.endsWith('/preview')) return route.fulfill({ contentType: 'image/jpeg', body: customerImage });
    if (path === photos + '/original/preview') return route.fulfill({ contentType: 'image/jpeg', body: customerImage });
    if (path === '/api/mock-theme.svg') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#62828a"/></svg>' });
    if (path === photos + '/ai') {
      if (request.method() === 'POST') {
        generations.push(request.postDataJSON());
        job = { id: 'mock-colour-result', kind: 'effect', state: 'processing', theme_id: 'astronaut', provider: 'mock',
          messages: [], aspect_ratio: '3:2', deadline_at: new Date(Date.now() + 120_000).toISOString() };
        return json(job);
      }
      return json({ enabled: true, reason: 'mock', provider: 'mock', remaining: 3 - generations.length, daily_remaining: 100,
        consent_version: 'mock-notice', timeout_seconds: 120, jobs: job ? [job] : [],
        themes: [{ id: 'astronaut', names: { en: 'Astronaut', tr: 'Astronot' }, thumbnail: '/api/mock-theme.svg' }], ...catalogOptions });
    }
    if (path === photos + '/ai/jobs/mock-colour-result') {
      if (unavailable) return route.fulfill({ status: 503, json: { messages: [{ key: 'ai.status.unavailable' }] } });
      return json(job);
    }
    if (path === photos + '/ai/mock-colour-result/preview') {
      await imageGate; return route.fulfill({ contentType: 'image/jpeg', body: sample });
    }
    if (path === photos + '/print-jobs') {
      if (request.method() === 'GET') return json(null);
      deliveries.push({ kind: 'print', body: request.postDataJSON() });
      return json({ id: 'mock-print', state: 'failed', messages: [{ key: 'messages.printRequest' }] });
    }
    if (path === photos + '/phone-links/settings') return json({ provider: 'local', available: true, test_uploads_allowed: true });
    if (path === photos + '/phone-links') {
      deliveries.push({ kind: 'qr', body: request.postDataJSON() });
      return json({ url: 'http://127.0.0.1/download/mock', qr_image: 'data:image/jpeg;base64,' + sample.toString('base64'), expires_at: new Date(Date.now() + 60_000).toISOString() });
    }
    unexpected.push(path); await route.abort();
  });
  return { generations, deliveries, unexpected, releaseImage,
    complete: () => { job = { ...job!, state: 'completed' }; },
    refuse: () => { job = { ...job!, state: 'failed', messages: [{ key: 'ai.status.refused' }] }; },
    age: () => { job = { ...job!, deadline_at: new Date(Date.now() + 60_000).toISOString() }; },
    setUnavailable: (value: boolean) => unavailable = value,
    credentials: () => { job = { ...job!, state: 'failed', messages: [{ key: 'ai.status.credentials' }] }; },
  };
}

for (const screen of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 1080, height: 1920 }]) {
  for (const language of ['en', 'tr']) {
    test(`Coffee Cup Adventure nine-theme Lookbook at ${screen.width}x${screen.height} ${language}`, async ({ page }, testInfo) => {
      const themes = [
        ['time-machine', 'Time Machine', 'Zaman Makinesi'], ['astronaut', 'Astronaut', 'Astronot'],
        ['scientist', 'Scientist', 'Bilim insanı'], ['red-carpet', 'Red-carpet look', 'Kırmızı halı'],
        ['superhero', 'Superhero', 'Süper kahraman'], ['tiny-world', 'Giant in a tiny world', 'Minik dünyada dev'],
        ['coffee-adventure', 'Coffee Cup Adventure', 'Kahve Fincanı Macerası'],
        ['crowd-portrait', 'Crowd Portrait', 'Kalabalıktan Portre'], ['limited-edition', 'Limited Edition', 'Sınırlı Üretim'],
      ].map(([id, en, tr]) => ({ id, names: { en, tr }, thumbnail: '/api/mock-theme.svg' }));
      const booth = await mockBooth(page, false, { themes });
      await page.setViewportSize(screen); await page.goto('/session'); await chooseAI(page);
      if (language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
      await expect(page.locator('.theme-card')).toHaveCount(9);
      const card = page.getByRole('button', { name: language === 'en' ? 'Coffee Cup Adventure' : 'Kahve Fincanı Macerası', exact: true });
      await card.click(); await expect(card).toHaveAttribute('aria-pressed', 'true');
      const image = card.locator('img');
      await expect(image).toHaveAttribute('src', '/assets/ai-examples/coffee-adventure.webp');
      await expect.poll(() => image.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      await expect(image).toHaveCSS('object-fit', 'contain');
      expect(await page.locator('.theme-caption').evaluateAll(captions =>
        captions.every(caption => caption.scrollHeight <= caption.clientHeight && caption.scrollWidth <= caption.clientWidth))).toBe(true);
      await expect(page.locator('.create-action')).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(screen.width);
      expect(booth.generations).toHaveLength(0);
      await page.screenshot({ path: testInfo.outputPath('coffee-adventure-lookbook.png'), fullPage: true });
      await page.locator('.format-field select').selectOption('2:3');
      await page.locator('.create-action').click();
      await expect.poll(() => booth.generations.length).toBe(1);
      expect(booth.generations[0]).toMatchObject({ theme_id: 'coffee-adventure', locale: language, output_format: '2:3' });
      expect(booth.unexpected).toEqual([]);
    });
  }
}

for (const screen of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 1080, height: 1920 }]) {
  for (const language of ['en', 'tr']) {
    test(`Limited Edition eight-theme Lookbook at ${screen.width}x${screen.height} ${language}`, async ({ page }, testInfo) => {
      const ids = ['time-machine', 'astronaut', 'scientist', 'red-carpet', 'superhero', 'tiny-world', 'crowd-portrait', 'limited-edition'];
      const booth = await mockBooth(page, false, { themes: ids.map(id => ({ id,
        names: { en: id === 'limited-edition' ? 'Limited Edition' : id,
          tr: id === 'limited-edition' ? 'Sınırlı Üretim' : id }, thumbnail: '/api/mock-theme.svg' })) });
      await page.setViewportSize(screen); await page.goto('/session'); await chooseAI(page);
      if (language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
      await expect(page.locator('.theme-card')).toHaveCount(8);
      const card = page.getByRole('button', { name: language === 'en' ? 'Limited Edition' : 'Sınırlı Üretim', exact: true });
      await card.click(); await expect(card).toHaveAttribute('aria-pressed', 'true');
      const image = card.locator('img');
      await expect(image).toHaveAttribute('src', `/assets/ai-examples/limited-edition-${language}.webp`);
      await expect.poll(() => image.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      expect(await image.evaluate(img => getComputedStyle(img).objectFit)).toBe('contain');
      await expect(page.locator('.create-action')).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(screen.width);
      expect(booth.generations).toHaveLength(0);
      await page.screenshot({ path: testInfo.outputPath('limited-edition-lookbook.png'), fullPage: true });
      await page.locator('.format-field select').selectOption('3:2');
      await page.locator('.create-action').click();
      await expect.poll(() => booth.generations.length).toBe(1);
      expect(booth.generations[0]).toMatchObject({ theme_id: 'limited-edition', locale: language, output_format: '3:2' });
      expect(booth.unexpected).toEqual([]);
    });
  }
}

for (const screen of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 1080, height: 1920 }]) {
  for (const language of ['en', 'tr']) {
    test(`Crowd Portrait seven-theme Lookbook at ${screen.width}x${screen.height} ${language}`, async ({ page }, testInfo) => {
      const ids = ['time-machine', 'astronaut', 'scientist', 'red-carpet', 'superhero', 'tiny-world', 'crowd-portrait'];
      const booth = await mockBooth(page, false, { themes: ids.map(id => ({ id,
        names: { en: id === 'crowd-portrait' ? 'Crowd Portrait' : id,
          tr: id === 'crowd-portrait' ? 'Kalabalıktan Portre' : id }, thumbnail: '/api/mock-theme.svg' })) });
      await page.setViewportSize(screen); await page.goto('/session'); await chooseAI(page);
      if (language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
      await expect(page.locator('.theme-card')).toHaveCount(7);
      const card = page.getByRole('button', { name: language === 'en' ? 'Crowd Portrait' : 'Kalabalıktan Portre', exact: true });
      await card.click(); await expect(card).toHaveAttribute('aria-pressed', 'true');
      const image = card.locator('img');
      await expect.poll(() => image.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      expect(await image.evaluate(img => getComputedStyle(img).objectFit)).toBe('contain');
      await expect(page.locator('.create-action')).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(screen.width);
      await page.screenshot({ path: testInfo.outputPath('crowd-lookbook.png'), fullPage: true });
      expect(booth.generations).toHaveLength(0); expect(booth.unexpected).toEqual([]);
    });
  }
}

for (const screen of [
  { width: 1476, height: 900, language: 'en' },
  { width: 1920, height: 1080, language: 'en' },
  { width: 1366, height: 768, language: 'tr' },
  { width: 1080, height: 1920, language: 'tr' },
]) {
  test(`New Year frame rows align with the studio controls at ${screen.width}×${screen.height}`, async ({ page }, testInfo) => {
    const frames: CreativeTreatment[] = Array.from({ length: 16 }, (_, index) => ({
      id: `alignment-frame-${index}`, name: `Frame ${index + 1}`, description: '', category: 'new-year-frame',
      preview: '/assets/ai-examples/new-year.webp', preview_width: 1200, preview_height: 1800,
      result: { id: `alignment-result-${index}`, kind: 'creative', state: 'completed', detail: '' },
    }));
    const effects: CreativeTreatment[] = ['portrait-atlas', 'parallel-portrait', 'film-frame', 'classic-filter']
      .map(id => ({ id, name: id, description: '', result: null }));
    const booth = await mockBooth(page, false, {}, sample, [...effects,
      { id: 'hazar-station-portrait', name: 'Station · Portrait', description: '', category: 'frame', result: null }, ...frames]);
    await page.setViewportSize(screen); await page.goto('/session');
    if (screen.language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
    await page.locator('.classic-choice-action').click();
    const toggle = page.locator('.studio-treatments .new-year-frame-button');
    await toggle.click(); await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const cards = page.locator('#studio-new-year-options .studio-frame-template');
    await expect(cards).toHaveCount(16);
    await expect(cards.first()).toHaveAttribute('aria-pressed', 'true');
    const edges = await page.locator('.studio').evaluate(studio => {
      const controls = studio.querySelector('.studio-treatments')!.getBoundingClientRect();
      const boxes = Array.from(studio.querySelectorAll('#studio-new-year-options .studio-frame-template'))
        .map(card => card.getBoundingClientRect());
      const firstRow = boxes.filter(box => Math.abs(box.top - boxes[0].top) < 1);
      return { leftGap: firstRow[0].left - controls.left, rightGap: controls.right - firstRow.at(-1)!.right,
        widths: firstRow.map(box => box.width), scrollWidth: document.documentElement.scrollWidth };
    });
    expect(Math.abs(edges.leftGap)).toBeLessThanOrEqual(1);
    expect(Math.abs(edges.rightGap)).toBeLessThanOrEqual(1);
    expect(Math.max(...edges.widths) - Math.min(...edges.widths)).toBeLessThanOrEqual(1);
    expect(edges.scrollWidth).toBe(screen.width);
    if (screen.width === 1476) await page.screenshot({ path: testInfo.outputPath('new-year-aligned.png'), fullPage: true });
    await toggle.click(); await expect(page.locator('#studio-new-year-options')).toBeHidden();
    await toggle.click(); await expect(cards.first()).toHaveAttribute('aria-pressed', 'true');
    expect(booth.generations).toHaveLength(0); expect(booth.unexpected).toEqual([]);
  });
}

for (const size of [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1366, height: 768 }]) {
  for (const language of ['en', 'tr']) {
    test(`approved Choice and Consent ${size.width}×${size.height} ${language}`, async ({ page }, testInfo) => {
      // Gemini is only a displayed catalogue value here; every HTTP route is mocked and no generation is requested.
      const customer = readFileSync(resolve('e2e/fixtures/fictional-customer.jpg'));
      const booth = await mockBooth(page, false, { provider: 'gemini' }, customer);
      await page.setViewportSize(size); await page.goto('/session');
      if (language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
      const choice = page.locator('.experience-choice'); await expect(choice).toBeVisible();
      const middleExample = choice.locator('.example-portraits figure').nth(1);
      await expect(middleExample.locator('img')).toHaveAttribute('src', '/assets/ai-examples/entry-superhero.webp');
      await expect(middleExample.locator('figcaption')).toHaveText(language === 'tr' ? 'Süper kahraman' : 'Superhero');
      await expect(page.locator('.ai-choice-action')).toBeEnabled();
      await expect.poll(() => page.locator('.example-portraits img').evaluateAll(images => images.every(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
      const geometry = async () => page.evaluate(() => ({
        width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
        visibleButtons: Array.from(document.querySelectorAll('app-ai-entry button,.session-end button')).filter(button => button.checkVisibility()).map(button => { const r = button.getBoundingClientRect(); return { height: r.height, right: r.right, bottom: r.bottom }; }),
      }));
      if ((size.width === 1920 && language === 'en') || (size.width === 1080 && language === 'tr')) await page.screenshot({ path: testInfo.outputPath('approved-choice.png') });
      let layout = await geometry(); expect(layout.width).toBe(size.width);
      expect(layout.height).toBeLessThanOrEqual(size.height + 1);
      for (const button of layout.visibleButtons) { expect(button.height).toBeGreaterThanOrEqual(64); expect(button.right).toBeLessThanOrEqual(size.width); expect(button.bottom).toBeLessThanOrEqual(size.height); }
      await page.locator('.ai-choice-action').click();
      const consent = page.locator('.consent-screen'); await expect(consent).toBeVisible();
      const checkbox = consent.getByRole('checkbox', { name: language === 'en'
        ? 'I consent to the AI processing of my selected photo.'
        : 'Seçtiğim fotoğrafın yapay zekâ ile işlenmesine açık rıza veriyorum.' });
      await expect(checkbox).not.toBeChecked();
      await expect(consent.locator('.entry-primary')).toBeDisabled();
      await expect(consent.locator('.consent-actions .entry-secondary')).toBeEnabled();
      await expect(consent.locator('.consent-copy p')).toHaveCount(0);
      await expect(consent.locator('.consent-photograph figcaption')).toHaveCount(0);
      expect(booth.generations).toHaveLength(0);
      const privacy = consent.getByRole('button', { name: language === 'en'
        ? 'Read the AI privacy notice' : 'Yapay zekâ aydınlatma metnini okuyun', exact: true });
      const dialog = page.getByRole('dialog', { name: language === 'en' ? 'AI privacy notice' : 'Yapay zekâ aydınlatma metni', exact: true });
      await expect(dialog).not.toBeVisible();
      if ((size.width === 1920 && language === 'en') || (size.width === 1080 && language === 'tr')) await page.screenshot({ path: testInfo.outputPath('approved-consent.png') });
      layout = await geometry(); expect(layout.width).toBe(size.width);
      expect(layout.height).toBeLessThanOrEqual(size.height + 1);
      for (const button of layout.visibleButtons) { expect(button.height).toBeGreaterThanOrEqual(64); expect(button.bottom).toBeLessThanOrEqual(size.height); }
      const primaryTile = await consent.locator('.consent-actions .entry-primary').boundingBox();
      const secondaryTile = await consent.locator('.consent-actions .entry-secondary').boundingBox();
      const privacyRow = await privacy.boundingBox();
      const checkboxRow = await consent.locator('.consent-check').boundingBox();
      const actions = await consent.locator('.consent-actions').boundingBox();
      expect(primaryTile!.width / secondaryTile!.width).toBeCloseTo(1.5, 1);
      expect(primaryTile!.y).toBeCloseTo(secondaryTile!.y, 0);
      expect(primaryTile!.height).toBeGreaterThanOrEqual(220);
      expect(secondaryTile!.height).toBeCloseTo(primaryTile!.height, 0);
      expect(privacyRow!.width).toBeCloseTo(actions!.width, 0);
      expect(privacyRow!.y + privacyRow!.height).toBeLessThanOrEqual(checkboxRow!.y);
      expect(checkboxRow!.y + checkboxRow!.height).toBeLessThanOrEqual(actions!.y);
      for (const tile of await consent.locator('.consent-tile').all()) {
        const content = await tile.evaluate(element => {
          const bounds = element.getBoundingClientRect();
          const icon = element.querySelector('.tile-symbol')!.getBoundingClientRect();
          const label = element.querySelector('.tile-label')!.getBoundingClientRect();
          return { iconHeight: icon.height, iconLeft: icon.left - bounds.left,
            gap: label.top - icon.bottom, bottomInset: bounds.bottom - label.bottom,
            labelRight: label.right, right: bounds.right };
        });
        expect(content.iconHeight).toBeGreaterThanOrEqual(72); expect(content.iconLeft).toBeLessThanOrEqual(32);
        expect(content.gap).toBeGreaterThanOrEqual(16); expect(content.gap).toBeLessThanOrEqual(28);
        expect(content.bottomInset).toBeGreaterThanOrEqual(16);
        expect(content.labelRight).toBeLessThan(content.right);
      }
      const mutations: string[] = [];
      page.on('request', request => { if (request.method() !== 'GET') mutations.push(request.url()); });
      await privacy.focus(); await page.keyboard.press('Enter');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('heading')).toBeFocused();
      await page.keyboard.press('Shift+Tab'); await expect(dialog.getByRole('region')).toBeFocused();
      await expect(dialog.locator('.consent-notice')).toContainText(language === 'en' ? '55 days' : '55 gün');
      await expect(dialog.locator('.consent-notice')).toContainText(language === 'en' ? "Google's Gemini" : "Google'ın Gemini");
      await expect(dialog.locator('.consent-notice')).toContainText(language === 'en' ? 'outside Türkiye' : 'Türkiye dışında');
      await expect(dialog.locator('.consent-notice')).toContainText(language === 'en' ? 'until the operator deletes' : 'işletmeci silene kadar');
      const close = dialog.getByRole('button', { name: language === 'en' ? 'Close' : 'Kapat', exact: true });
      await page.keyboard.press('Tab'); await expect(close).toBeFocused();
      await page.keyboard.press('Tab'); await expect(dialog.getByRole('region')).toBeFocused();
      await page.keyboard.press('Tab'); await expect(close).toBeFocused();
      await page.keyboard.press('Shift+Tab'); await expect(dialog.getByRole('region')).toBeFocused();
      if ((size.width === 1920 && language === 'en') || (size.width === 1080 && language === 'tr')) await dialog.screenshot({ path: testInfo.outputPath('privacy-notice.png') });
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible(); await expect(privacy).toBeFocused();
      await expect(checkbox).not.toBeChecked();
      await expect(consent.locator('.entry-primary')).toBeDisabled();
      await privacy.click(); await expect(dialog).toBeVisible();
      await close.click(); await expect(dialog).not.toBeVisible(); await expect(privacy).toBeFocused();
      await expect(checkbox).not.toBeChecked();
      await checkbox.check();
      await privacy.click(); await close.click(); await expect(checkbox).toBeChecked();
      if ((size.width === 1920 && language === 'en') || (size.width === 1080 && language === 'tr')) await page.screenshot({ path: testInfo.outputPath('consent-tiles-enabled.png') });
      await consent.locator('.entry-primary').click();
      await expect(page.locator('.ai-themes')).toBeVisible();
      expect(booth.generations).toHaveLength(0);
      expect(mutations).toEqual([]);
      expect(booth.unexpected).toEqual([]);
    });
  }
}

test('privacy notice scrolls within the dialog and keeps its close action available', async ({ page }) => {
  const booth = await mockBooth(page, false, { provider: 'gemini' });
  await page.setViewportSize({ width: 1366, height: 768 }); await page.goto('/session');
  await page.locator('.ai-choice-action').click();
  await page.setViewportSize({ width: 1366, height: 520 });
  const privacy = page.getByRole('button', { name: 'Read the AI privacy notice', exact: true });
  await privacy.click();
  const dialog = page.getByRole('dialog', { name: 'AI privacy notice', exact: true });
  const copy = dialog.getByRole('region');
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  expect(await copy.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  await copy.focus(); await page.keyboard.press('End');
  await expect.poll(() => copy.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  const bounds = await close.boundingBox();
  expect(bounds!.y).toBeGreaterThanOrEqual(0); expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(520);
  await close.click(); await expect(privacy).toBeFocused();
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await privacy.click();
  await expect(copy).not.toBeFocused();
  expect(await copy.evaluate(element => element.scrollTop)).toBe(0);
  await close.click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Agree and choose a theme', exact: true }).click();
  await expect(page.locator('.ai-themes')).toBeVisible();
  expect(booth.generations).toHaveLength(0); expect(booth.unexpected).toEqual([]);
});

test('first saved photo stays understandable at the cap and with a failed thumbnail on a narrow screen', async ({ page }) => {
  const saved: AIJob = { id: 'mock-colour-result', kind: 'effect', state: 'completed', theme_id: 'astronaut', provider: 'mock',
    messages: [], deadline_at: new Date().toISOString(), aspect_ratio: '3:2' };
  const booth = await mockBooth(page, false, { jobs: [saved], enabled: false, reason: 'limit', remaining: 0 });
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/session'); await chooseAI(page);
  const results = page.locator('.ai-results-screen'); await expect(results).toBeVisible();
  const narrowCreate = await results.locator('.create-another').boundingBox();
  const narrowChange = await results.locator('.results-experiences').boundingBox();
  expect(narrowChange!.width).toBeCloseTo(narrowCreate!.width, 0);
  expect(narrowChange!.height).toBeCloseTo(narrowCreate!.height, 0);
  await expect(results.locator('.saved-photo')).toHaveCount(1);
  await expect(results.locator('.saved-photo')).toHaveAttribute('aria-label', 'Photo 1 · Astronaut');
  await expect(results.locator('.create-another')).toBeDisabled();
  await expect(results.locator('.results-unavailable')).toContainText("session's AI generation allowance");
  await results.locator('.version-preview img').evaluate(image => image.dispatchEvent(new Event('error')));
  await expect(results.locator('.version-preview img')).toHaveCount(0);
  await expect(results.locator('.saved-photo')).toContainText('Photo 1');
  await expect(results.locator('.saved-photo')).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await expectSessionButtonsTogether(page);
  await expect(results.locator('.use-original')).toHaveCount(0);
  await results.locator('.results-experiences').click();
  await expect(page.locator('.experience-choice')).toBeVisible();
  await page.locator('.classic-choice-action').click();
  await expect(page.locator('app-creative-studio .photo-stage img')).toHaveAttribute('src', photos + '/original/preview');
  await expect(page.locator('.ai-results-screen')).toHaveCount(0);
  expect(booth.generations).toHaveLength(0); expect(booth.unexpected).toEqual([]);
});

for (const state of [
  { reason: 'noKey', remaining: 3, daily_remaining: 100, text: 'no API key' },
  { reason: 'offline', remaining: 3, daily_remaining: 100, text: 'internet connection' },
  { reason: 'limit', remaining: 0, daily_remaining: 100, text: "session's" },
  { reason: 'limit', remaining: 3, daily_remaining: 0, text: "Today's" },
]) {
  test(`Choice explains ${state.reason}/${state.remaining} without losing Classic`, async ({ page }) => {
    const booth = await mockBooth(page, false, { ...state, enabled: false });
    await page.goto('/session');
    await expect(page.locator('.ai-choice-action')).toBeDisabled();
    await expect(page.locator('.entry-notice')).toContainText(state.text);
    await expect(page.locator('.example-portraits img')).toHaveCount(3);
    await page.locator('.classic-choice-action').click();
    await expect(page.locator('app-ai-entry')).toHaveCount(0);
    await expect(page.locator('app-creative-studio .photo-stage img')).toBeVisible();
    expect(booth.generations).toHaveLength(0); expect(booth.unexpected).toEqual([]);
  });
}

test('keeps entry controls readable and reachable on a narrow display', async ({ page }, testInfo) => {
  const booth = await mockBooth(page, false, { provider: 'gemini' });
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/session');
  await expect(page.locator('.experience-choice')).toBeVisible();
  const middleExample = page.locator('.example-portraits figure').nth(1);
  await expect(middleExample.locator('img')).toHaveAttribute('src', '/assets/ai-examples/entry-superhero.webp');
  await expect.poll(() => middleExample.locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await page.screenshot({ path: testInfo.outputPath('superhero-entry-mobile-en.png'), fullPage: true });
  await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
  await expect(middleExample.locator('figcaption')).toHaveText('Süper kahraman');
  await page.screenshot({ path: testInfo.outputPath('superhero-entry-mobile-tr.png'), fullPage: true });
  await page.getByRole('button', { name: 'English', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.locator('.ai-choice-action').click();
  await expect(page.locator('.consent-screen')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('checkbox').check();
  await expect(page.locator('.consent-actions .entry-primary')).toBeEnabled();
  await page.locator('.consent-actions .entry-secondary').click();
  await expect(page.locator('app-creative-studio .photo-stage img')).toBeVisible();
  expect(booth.generations).toHaveLength(0); expect(booth.unexpected).toEqual([]);
});

async function chooseAI(page: Page) {
  await page.locator('.ai-choice-action').click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Agree and choose a theme', exact: true }).click();
}

test('developer simulation uses customer consent, waiting, reveal and regeneration with a visible badge', async ({ page }) => {
  const booth = await mockBooth(page, false, { test_mode: 'simulate', test_unlimited: true,
    test_notice: 'developer.simulateNotice', remaining: 0, daily_remaining: 0 });
  await page.goto('/session');
  await expect(page.locator('app-root > app-test-mode-badge')).toContainText('TEST MODE');
  await expect(page.locator('app-root > app-test-mode-badge')).toContainText('Sample photo');
  await chooseAI(page);
  await page.locator('.customer-ticket').click();
  await expect(page.locator('.lookbook-original .test-mode-badge')).toBeVisible();
  await expect(page.locator('.lookbook-original .test-mode-badge')).toContainText('Sample photo');
  await page.locator('.lookbook-original button').first().click();
  await page.getByRole('button', { name: 'Astronaut', exact: true }).click();
  await page.getByRole('button', { name: 'Create my AI photo', exact: true }).click();
  const room = page.locator('.colour-room');
  await expect(room).toBeVisible();
  await expect(room.locator('.test-mode-badge')).toBeVisible();
  await expect(room.locator('.test-mode-badge')).toContainText('Sample photo');
  booth.complete();
  await room.getByRole('button', { name: 'Continue to my photo', exact: true }).click();
  await expect(page.locator('.ai-results-screen')).toBeVisible();
  await page.locator('.create-another').click();
  await expect(page.locator('.lookbook')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create my AI photo', exact: true })).toBeEnabled();
  expect(booth.generations).toHaveLength(1);
  expect(booth.unexpected).toEqual([]);
});

async function expectSessionButtonsTogether(page: Page) {
  const buttons = await page.locator('.session-end').evaluate(footer => {
    const cancel = footer.querySelector('.session-cancel')!, finish = footer.querySelector('.session-finish')!;
    const left = cancel.getBoundingClientRect(), right = finish.getBoundingClientRect();
    return { gap: right.left - left.right, topDifference: Math.abs(left.top - right.top),
      bottom: Math.max(left.bottom, right.bottom), right: right.right, cancelBorder: getComputedStyle(cancel).borderTopWidth };
  });
  expect(buttons.gap).toBeGreaterThanOrEqual(0); expect(buttons.gap).toBeLessThanOrEqual(16);
  expect(buttons.topDifference).toBeLessThanOrEqual(1); expect(buttons.cancelBorder).toBe('1px');
  expect(buttons.right).toBeLessThanOrEqual(page.viewportSize()!.width);
  return buttons;
}

test('reveals only an available image and hands off to unchanged effect delivery controls', async ({ page }) => {
  const booth = await mockBooth(page, true);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/session'); await chooseAI(page);
  await page.getByRole('button', { name: 'Astronaut', exact: true }).click();
  await page.getByRole('button', { name: 'Create my AI photo', exact: true }).click();
  const room = page.locator('.colour-room');
  await expect(room).toBeVisible();
  expect(await room.evaluate(e => e.matches(':modal'))).toBe(true);
  await expect(room.locator('.room-result')).toHaveCount(0);
  // A completed job alone must not uncover a blank or unloaded photograph.
  booth.complete();
  await expect(room.getByText('Your portrait is saved. Opening your photograph…', { exact: true })).toBeVisible();
  await expect(room).not.toHaveClass(/is-revealed/);
  await expect(room.getByRole('button', { name: 'Continue to my photo' })).toHaveCount(0);
  booth.releaseImage();
  await expect(room).toHaveClass(/is-revealed/);
  expect(await room.locator('.room-original').evaluate(e => getComputedStyle(e).animationPlayState)).toBe('paused');
  expect(await room.locator('.room-result').evaluate(e => getComputedStyle(e).animationName)).toBe('none');
  await room.getByRole('button', { name: 'View original', exact: true }).click();
  await expect(room.locator('.original-view img')).toHaveAttribute('src', photos + '/original/preview');
  await room.getByRole('button', { name: 'Back to the experience', exact: true }).click();
  await room.getByRole('button', { name: 'Continue to my photo', exact: true }).click();
  await expect(room).toHaveCount(0);
  await expect(page.locator('.ai-panel .photo-stage img')).toHaveAttribute('src', photos + '/ai/mock-colour-result/preview');
  await expect(page.locator('.ai-panel a[download]')).toHaveAttribute('href', photos + '/ai/mock-colour-result/download');
  // Opening the new picker must not replace, regenerate or strand a saved effect.
  await expect(page.locator('.ai-panel .ai-themes')).toHaveCount(0);
  await expect(page.locator('.ai-panel').getByRole('combobox', { name: 'Print format', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Choose a theme', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Explore theme gallery', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Create another AI photo', exact: true }).click();
  await expect(page.locator('app-ai-lookbook')).toBeVisible();
  expect(booth.generations).toHaveLength(1);
  await expect(page.locator('.selection-summary')).toContainText('2 creations available');
  await expect(room).toHaveCount(0);
  await page.getByRole('button', { name: 'View saved AI photos', exact: true }).click();
  await expect(page.locator('.ai-panel .photo-stage img')).toHaveAttribute('src', photos + '/ai/mock-colour-result/preview');
  await page.getByRole('button', { name: 'Download on phone', exact: true }).click();
  await expect(page.locator('.phone-download img')).toBeVisible();
  await page.getByRole('button', { name: 'Print', exact: true }).click();
  expect(booth.deliveries).toEqual([
    { kind: 'qr', body: { asset_id: 'mock-colour-result', kind: 'effect' } },
    { kind: 'print', body: { asset_id: 'mock-colour-result', kind: 'effect' } },
  ]);
  expect(booth.generations).toHaveLength(1);
  expect(booth.unexpected).toEqual([]);
});

test('returns to Classic without cancelling, restores the elapsed wait and recovers from refusal', async ({ page }) => {
  const booth = await mockBooth(page);
  await page.goto('/session'); await chooseAI(page);
  await page.getByRole('button', { name: 'Astronaut', exact: true }).click();
  await page.getByRole('button', { name: 'Create my AI photo', exact: true }).click();
  await expect(page.locator('.colour-room')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.colour-room')).toHaveCount(0);
  await expect(page.locator('app-creative-studio .photo-stage img')).toBeVisible();
  booth.age(); await page.reload(); await chooseAI(page);
  const room = page.locator('.colour-room');
  await expect(room).toBeVisible();
  await expect(room.locator('.elapsed')).toContainText('1:');
  expect(booth.generations).toHaveLength(1);
  booth.setUnavailable(true);
  await expect(room.getByRole('alert')).toContainText('temporarily unavailable');
  booth.setUnavailable(false);
  await expect(room.getByRole('alert')).toHaveCount(0);
  booth.refuse();
  await expect(room.getByRole('alert')).toContainText('content policy');
  await expect(room).toHaveClass(/is-stopped/);
  await room.getByRole('button', { name: 'Return to themes and saved photos', exact: true }).click();
  await expect(room).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Where will your story go?', exact: true })).toBeVisible();
  expect(booth.generations).toHaveLength(1);
  expect(booth.unexpected).toEqual([]);
});

const lookbookThemes = [
  { id: 'astronaut', names: { en: 'Astronaut', tr: 'Astronot' } },
  { id: 'red-carpet', names: { en: 'Red-carpet look', tr: 'Kırmızı halı' } },
  { id: 'scientist', names: { en: 'Scientist', tr: 'Bilim insanı' } },
  { id: 'superhero', names: { en: 'Superhero', tr: 'Süper kahraman' } },
  { id: 'tiny-world', names: { en: 'Giant in a tiny world', tr: 'Minik bir dünyada dev' } },
].map(theme => ({ ...theme, thumbnail: '/api/mock-theme.svg' }));

test('keeps Time Machine first without selecting a theme until the guest chooses', async ({ page }) => {
  const booth = await mockBooth(page, false, { themes: [
    { id: 'time-machine', names: { en: 'Time Machine', tr: 'Zaman Makinesi' }, thumbnail: '/api/mock-theme.svg',
      year_selection: { min: 1920, max: 2026, default: 1970 } },
    ...lookbookThemes,
  ] });
  await page.goto('/session'); await chooseAI(page);
  const gallery = page.locator('app-ai-lookbook');
  await expect(gallery.locator('.theme-card').first()).toHaveAttribute('aria-label', 'Time Machine');
  await expect(gallery.locator('.theme-card').first().locator('img')).toHaveCSS('object-fit', 'cover');
  await expect(gallery.locator('.theme-card[aria-pressed="true"]')).toHaveCount(0);
  await expect(gallery.locator('.create-action')).toBeDisabled();
  await expect(gallery.getByRole('slider')).toHaveCount(0);
  await gallery.getByRole('button', { name: 'Time Machine', exact: true }).click();
  await expect(gallery.getByRole('slider')).toHaveValue('1970');
  await expect(gallery.locator('.create-action')).toBeEnabled();
  expect(booth.generations).toHaveLength(0);
  await page.reload(); await chooseAI(page);
  await expect(gallery.locator('.theme-card[aria-pressed="true"]')).toHaveCount(0);
  await expect(gallery.locator('.create-action')).toBeDisabled();
  expect(booth.generations).toHaveLength(0); expect(booth.unexpected).toEqual([]);
});

for (const size of [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1366, height: 768 }]) {
  for (const language of ['en', 'tr']) {
    test(`Lookbook fits ${size.width}×${size.height} ${language}, selects without uploading and keeps the original reachable`, async ({ page }, testInfo) => {
      const customer = readFileSync(resolve('e2e/fixtures/fictional-customer.jpg'));
      const booth = await mockBooth(page, false, { themes: lookbookThemes }, customer);
      await page.setViewportSize(size); await page.goto('/session'); await chooseAI(page);
      if (language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
      const gallery = page.locator('app-ai-lookbook'); await expect(gallery).toBeVisible();
      await expect(gallery.locator('.dock-back')).toHaveCount(0);
      const back = page.locator('.session-end .session-experiences');
      await expect(back).toHaveText(language === 'en' ? 'Back to experiences' : 'Deneyim seçimine dön');
      await expect(gallery.locator('.lookbook-nav')).toHaveCount(0);
      await expect(gallery.locator('.theme-card')).toHaveCount(5);
      await expect.poll(() => gallery.locator('.theme-photo img').evaluateAll(images => images.every(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
      await gallery.getByRole('button', { name: language === 'en' ? 'Scientist' : 'Bilim insanı', exact: true }).click();
      await expect(gallery.locator('.selection-summary strong')).toHaveText(language === 'en' ? 'Scientist' : 'Bilim insanı');
      await expect(gallery.locator('[aria-pressed="true"]')).toHaveCount(1);
      await gallery.getByRole('combobox').selectOption('2:3');
      expect(booth.generations).toHaveLength(0);
      const layout = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
        select: (() => { const r = document.querySelector('app-ai-lookbook select')!.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; })(),
        create: (() => { const r = document.querySelector('app-ai-lookbook .create-action')!.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; })(),
        original: document.querySelector('app-ai-lookbook .customer-ticket img')!.getBoundingClientRect().width,
        examples: Array.from(document.querySelectorAll('app-ai-lookbook .theme-photo img')).map(image => ({ fit: getComputedStyle(image).objectFit, height: image.getBoundingClientRect().height })),
        controls: Array.from(document.querySelectorAll('app-ai-lookbook button,app-ai-lookbook select,.session-end button')).filter(e => e.checkVisibility()).map(e => { const r = e.getBoundingClientRect(); return { height: r.height, bottom: r.bottom, right: r.right, width: e.clientWidth, scrollWidth: e.scrollWidth }; }),
      }));
      expect(layout.width).toBe(size.width); expect(layout.height).toBeLessThanOrEqual(size.height + 1);
      const footer = await page.locator('.session-end').evaluate(footer => {
        const bounds = (selector: string) => { const r = footer.querySelector(selector)!.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top }; };
        return { back: bounds('.session-experiences'), cancel: bounds('.session-cancel'), finish: bounds('.session-finish') };
      });
      expect(footer.back.right).toBeLessThanOrEqual(footer.cancel.left);
      expect(footer.finish.left - footer.cancel.right).toBeGreaterThanOrEqual(0);
      expect(footer.finish.left - footer.cancel.right).toBeLessThanOrEqual(16);
      expect(Math.abs(footer.cancel.top - footer.finish.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(layout.select.top - layout.create.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(layout.select.bottom - layout.create.bottom)).toBeLessThanOrEqual(1);
      expect(layout.original).toBeGreaterThanOrEqual(128);
      for (const example of layout.examples) { expect(example.fit).toBe('cover'); expect(example.height).toBeGreaterThan(120); }
      const portraits = await gallery.locator('img.theme-portrait').evaluateAll(images => images.map(element => {
        const image = element as HTMLImageElement;
        const frame = image.parentElement!.getBoundingClientRect();
        const imageBox = image.getBoundingClientRect();
        const coveredHeight = Math.max(imageBox.height, imageBox.width * image.naturalHeight / image.naturalWidth);
        const style = getComputedStyle(image);
        const zoom = imageBox.height / frame.height;
        const cropOffset = parseFloat(style.objectPosition.split(' ').at(-1)!) * zoom;
        const crown = parseFloat(style.getPropertyValue('--portrait-crown')) * coveredHeight;
        const target = frame.height * .074;
        const shortestGap = crown - (coveredHeight - frame.height);
        return { actual: crown + cropOffset, expected: Math.min(crown, Math.max(shortestGap, target)) };
      }));
      expect(portraits).toHaveLength(5);
      for (const portrait of portraits) expect(Math.abs(portrait.actual - portrait.expected)).toBeLessThan(1);
      await expect(gallery.locator('.customer-ticket small')).toHaveText(language === 'en' ? 'YOUR ORIGINAL PHOTO' : 'ORİJİNAL FOTOĞRAFIN');
      await expect(gallery.locator('.customer-ticket')).not.toContainText('Your original is safe');
      await expect(gallery.locator('.disclosure')).toHaveCount(0);
      for (const control of layout.controls) { expect(control.height).toBeGreaterThanOrEqual(56); expect(control.bottom).toBeLessThanOrEqual(size.height); expect(control.right).toBeLessThanOrEqual(size.width); expect(control.scrollWidth).toBeLessThanOrEqual(control.width + 1); }
      await page.screenshot({ path: testInfo.outputPath(`lookbook-${size.width}-${language}.png`) });
      await gallery.locator('.customer-ticket').click();
      const original = gallery.locator('.lookbook-original'); await expect(original).toBeVisible();
      expect(await original.evaluate(e => e.matches(':modal'))).toBe(true);
      await expect(original.locator('img')).toHaveAttribute('src', photos + '/original/preview');
      await page.keyboard.press('Escape'); await expect(original).not.toBeVisible();
      await expect(gallery.locator('.customer-ticket')).toBeFocused();
      await gallery.locator('.create-action').click(); await expect(page.locator('.colour-room')).toBeVisible();
      expect(booth.generations).toHaveLength(1);
      expect(booth.generations[0]).toMatchObject({ asset_id: 'original', theme_id: 'scientist', output_format: '2:3', consent: true });
      expect(booth.unexpected).toEqual([]);
    });
  }
}

for (const screen of [{ width: 1579, height: 788 }, { width: 1620, height: 882 }]) {
test(`live Lookbook gives the full themes priority over the enlarged landscape original at ${screen.width}×${screen.height}`, async ({ page }, testInfo) => {
  const booth = await mockBooth(page, false, { provider: 'gemini', reason: 'ready', themes: lookbookThemes, test_mode: 'live', remaining: 10 });
  await page.setViewportSize(screen); await page.goto('/session'); await chooseAI(page);
  const gallery = page.locator('app-ai-lookbook');
  await expect.poll(() => gallery.locator('.theme-photo img').evaluateAll(images => images.every(image => (image as HTMLImageElement).naturalHeight > 0))).toBe(true);
  await expect(gallery.locator('.lookbook-notices')).toHaveCount(0);
  await expect(gallery).not.toContainText('Fictional theme examples');
  await expect(gallery).not.toContainText('Your original is safe');
  const drawn = await gallery.evaluate(host => {
    const original = host.querySelector<HTMLImageElement>('.customer-ticket img')!;
    const box = original.getBoundingClientRect();
    const scale = Math.min(box.width / original.naturalWidth, box.height / original.naturalHeight);
    const select = host.querySelector('select')!.getBoundingClientRect(), create = host.querySelector('.create-action')!.getBoundingClientRect();
    return { original: { width: original.naturalWidth * scale, height: original.naturalHeight * scale },
      themes: Array.from(host.querySelectorAll('.theme-photo')).map(frame => frame.getBoundingClientRect().height),
      topDifference: Math.abs(select.top - create.top), bottomDifference: Math.abs(select.bottom - create.bottom) };
  });
  expect(drawn.original.width).toBeGreaterThanOrEqual(120);
  for (const height of drawn.themes) { expect(height).toBeGreaterThan(250); expect(height).toBeGreaterThan(drawn.original.height); }
  expect(drawn.topDifference).toBeLessThanOrEqual(1); expect(drawn.bottomDifference).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath(`lookbook-live-${screen.width}.png`) });
  await page.locator('.session-experiences').click();
  await expect(page.locator('.experience-choice')).toBeVisible();
  await expect(page.locator('.session-experiences')).toHaveCount(0);
  await expect(page.locator('.session-end .session-cancel')).toBeVisible();
  expect(booth.generations).toHaveLength(0); expect(booth.unexpected).toEqual([]);
});
}

test('Lookbook respects configured themes and survives failed sample and original previews on a narrow display', async ({ page }) => {
  const booth = await mockBooth(page, false, { themes: [
    { id: 'custom', names: { en: 'A custom theme', tr: 'Özel bir tema' }, thumbnail: '/api/mock-theme.svg' },
    lookbookThemes[0],
  ] });
  await page.route('**/assets/ai-examples/astronaut.webp', route => route.abort());
  await page.route('**/photos/original/preview', route => route.abort());
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/session'); await chooseAI(page);
  const gallery = page.locator('app-ai-lookbook'); await expect(gallery.locator('.theme-card')).toHaveCount(2);
  await expect(gallery.getByRole('button', { name: 'A custom theme', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(gallery.locator('.theme-photo img').last()).toHaveAttribute('src', '/api/mock-theme.svg');
  await expect(gallery.locator('.theme-photo img').last()).toHaveCSS('object-fit', 'cover');
  await expect.poll(() => gallery.locator('.theme-photo img').evaluateAll(images => images.every(image => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await gallery.locator('.customer-ticket').click();
  const original = gallery.locator('.lookbook-original'); await expect(original).toContainText('its preview could not open');
  await original.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(original.locator('img')).toHaveAttribute('src', /preview_retry=1/);
  await page.keyboard.press('Escape');
  await expect(gallery.getByRole('button', { name: 'Back to Classic', exact: true })).toHaveCount(0);
  await page.locator('.session-end .session-experiences').click();
  await expect(page.locator('.experience-choice')).toBeVisible();
  await page.locator('.classic-choice-action').click();
  await expect(gallery).toHaveCount(0); await expect(page.locator('app-creative-studio')).toBeVisible();
  expect(booth.generations).toHaveLength(0); expect(booth.unexpected).toEqual([]);
});

for (const screen of [
  { width: 1920, height: 1080, language: 'en' },
  { width: 1080, height: 1920, language: 'tr' },
  { width: 1366, height: 768, language: 'tr' },
]) {
  test(`fits ${screen.width}×${screen.height} ${screen.language} and respects reduced motion`, async ({ page }, testInfo) => {
    const booth = await mockBooth(page);
    await page.setViewportSize(screen); await page.goto('/session'); await chooseAI(page);
    await page.getByRole('button', { name: 'Astronaut', exact: true }).click();
    await page.getByRole('button', { name: 'Create my AI photo', exact: true }).click();
    const room = page.locator('.colour-room'); await expect(room).toBeVisible();
    if (screen.language === 'tr') await room.getByRole('button', { name: 'Türkçe', exact: true }).click();
    await expect(room.locator('.room-result')).toHaveCount(0);
    const durations = await room.locator('.colour-installation > *').evaluateAll(elements => elements.map(e => parseFloat(getComputedStyle(e).animationDuration)));
    for (const [index, originalSeconds] of [17, 23, 13, 29, 19].entries()) expect(durations[index]).toBeCloseTo(originalSeconds / 1.2, 3);
    const float = await room.locator('.room-original').evaluate(image => {
      const animation = image.getAnimations()[0];
      animation.pause(); animation.currentTime = 0;
      const start = image.getBoundingClientRect();
      animation.currentTime = 3000;
      const top = image.getBoundingClientRect();
      animation.currentTime = 6000;
      const end = image.getBoundingClientRect();
      animation.play();
      return { rise: start.top - top.top, return: end.top - start.top, sideways: top.left - start.left };
    });
    expect(float.rise).toBeCloseTo(12, 1); expect(float.return).toBeCloseTo(0, 1); expect(float.sideways).toBe(0);
    await room.locator('.quiet-action').click();
    await expect(room).toHaveClass(/quiet-mode/);
    await expect.poll(() => room.locator('.colour-installation > *, .room-original').evaluateAll(elements => elements.every(e => getComputedStyle(e).animationName === 'none'))).toBe(true);
    await room.locator('.quiet-action').click();
    await expect(room).not.toHaveClass(/quiet-mode/);
    await expect.poll(() => room.locator('.room-original').evaluate(e => getComputedStyle(e).animationName)).toMatch(/portrait-float$/);
    const layout = await room.evaluate(dialog => {
      const bounds = dialog.getBoundingClientRect();
      return { width: bounds.width, height: bounds.height, clientHeight: dialog.clientHeight, scrollHeight: dialog.scrollHeight,
        controls: Array.from(dialog.querySelectorAll('button')).filter(button => button.checkVisibility()).map(button => { const r = button.getBoundingClientRect(); return { bottom: r.bottom, right: r.right, height: r.height }; }) };
    });
    expect(layout.width).toBe(screen.width); expect(layout.height).toBe(screen.height);
    expect(layout.scrollHeight).toBeLessThanOrEqual(layout.clientHeight + 1);
    for (const control of layout.controls) { expect(control.bottom).toBeLessThanOrEqual(screen.height); expect(control.right).toBeLessThanOrEqual(screen.width); expect(control.height).toBeGreaterThanOrEqual(44); }
    await page.screenshot({ path: testInfo.outputPath(`colour-room-${screen.width}-${screen.language}.png`) });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await room.locator('.colour-installation > *, .room-original').evaluateAll(elements => elements.every(e => getComputedStyle(e).animationName === 'none'))).toBe(true);
    booth.complete(); await expect(room).toHaveClass(/is-revealed/);
    await expect(room.locator('.room-primary')).toBeVisible();
    expect(await room.locator('.room-result').evaluate(e => getComputedStyle(e).transitionDuration)).toBe('0s');
    expect(booth.unexpected).toEqual([]);
  });
}

test('keeps long Turkish recovery copy and all actions apart at 1366×768', async ({ page }) => {
  const booth = await mockBooth(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/session'); await chooseAI(page);
  await page.getByRole('button', { name: 'Astronaut', exact: true }).click();
  await page.getByRole('button', { name: 'Create my AI photo', exact: true }).click();
  const room = page.locator('.colour-room');
  await room.getByRole('button', { name: 'Türkçe', exact: true }).click();
  booth.credentials(); await expect(room.getByRole('alert')).toContainText('Google');
  expect(await room.locator('.room-original').evaluate(e => getComputedStyle(e).animationPlayState)).toBe('paused');
  const areas = await room.evaluate(dialog => {
    const aside = dialog.querySelector('.room-aside')!.getBoundingClientRect();
    const footer = dialog.querySelector('.room-footer')!.getBoundingClientRect();
    const header = dialog.querySelector('.room-header')!.getBoundingClientRect();
    return { asideTop: aside.top, asideBottom: aside.bottom, footerTop: footer.top, headerBottom: header.bottom,
      clientHeight: dialog.clientHeight, scrollHeight: dialog.scrollHeight };
  });
  expect(areas.asideTop).toBeGreaterThan(areas.headerBottom);
  expect(areas.asideBottom).toBeLessThan(areas.footerTop);
  expect(areas.scrollHeight).toBeLessThanOrEqual(areas.clientHeight + 1);
  await room.getByRole('button', { name: "Klasik'e dön", exact: true }).click();
  await expect(room).toHaveCount(0);
  expect(booth.generations).toHaveLength(1);
  expect(booth.unexpected).toEqual([]);
});

for (const size of [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1366, height: 768 }]) {
  for (const language of ['en', 'tr']) {
    test(`AI results gallery ${size.width}×${size.height} ${language} keeps every action and version clear`, async ({ page }, testInfo) => {
      const jobs: AIJob[] = ['astronaut', 'red-carpet', 'tiny-world'].map((theme_id, index) => ({
        id: `gallery-${index + 1}`, kind: 'effect', state: 'completed', theme_id, provider: 'mock',
        messages: [], deadline_at: new Date().toISOString(), aspect_ratio: index === 1 ? '3:2' : '2:3',
      }));
      const booth = await mockBooth(page, false, { jobs, themes: lookbookThemes, remaining: 1 }, readFileSync(resolve('e2e/fixtures/fictional-customer.jpg')));
      const sampleNames = ['astronaut', 'red-carpet', 'tiny-world'];
      await page.route('**/ai/gallery-*/preview', route => {
        const id = route.request().url().match(/gallery-(\d)/)![1];
        return route.fulfill({ contentType: 'image/webp', body: readFileSync(resolve(`src/assets/ai-examples/${sampleNames[Number(id) - 1]}.webp`)) });
      });
      await page.setViewportSize(size); await page.goto('/session'); await chooseAI(page);
      if (language === 'tr') await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
      const results = page.locator('.ai-results-screen'); await expect(results).toBeVisible();
      await expect(results.locator('.use-original, .original-miniature, .results-context button')).toHaveCount(0);
      const navigation = await results.locator('.results-navigation').boundingBox();
      const creation = await results.locator('.create-another').boundingBox();
      const change = await results.locator('.results-experiences').boundingBox();
      expect(change!.width).toBeCloseTo(creation!.width, 0);
      expect(change!.height).toBeCloseTo(creation!.height, 0);
      if (size.width > size.height) expect(navigation!.x).toBeGreaterThanOrEqual(creation!.x + creation!.width + 16);
      else expect(navigation!.y + navigation!.height).toBeLessThanOrEqual(creation!.y);
      await expect(results.locator('.saved-photo')).toHaveCount(3);
      await expect(results.locator('.saved-photo[aria-pressed="true"]')).toHaveCount(1);
      await expect(results.locator('.results-context')).toContainText(language === 'en' ? 'Photo 3' : 'Fotoğraf 3');
      await expect.poll(() => results.locator('.version-preview img').evaluateAll(images => images.every(image => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
      const geometry = await results.evaluate(section => ({
        documentWidth: document.documentElement.scrollWidth, documentHeight: document.documentElement.scrollHeight,
        controls: Array.from(section.querySelectorAll('button, a[download]')).filter(e => e.checkVisibility()).map(e => { const r = e.getBoundingClientRect(); return { height: r.height, bottom: r.bottom, right: r.right }; }),
        photoHeight: section.querySelector('.photo-stage')!.getBoundingClientRect().height,
      }));
      expect(geometry.documentWidth).toBe(size.width); expect(geometry.documentHeight).toBeLessThanOrEqual(size.height + 1);
      expect((await expectSessionButtonsTogether(page)).bottom).toBeLessThanOrEqual(size.height);
      expect(geometry.photoHeight).toBeGreaterThanOrEqual(size.height > 1000 ? 400 : 250);
      for (const control of geometry.controls) { expect(control.height).toBeGreaterThanOrEqual(48); expect(control.bottom).toBeLessThanOrEqual(size.height); expect(control.right).toBeLessThanOrEqual(size.width); }
      if (language === 'en' || size.width === 1366) await page.screenshot({ path: testInfo.outputPath(`ai-results-${size.width}-${language}.png`) });
      await results.locator('.saved-photo').first().click();
      await expect(results.locator('.photo-stage > img')).toHaveAttribute('src', photos + '/ai/gallery-1/preview');
      await expect(results.locator('a[download]')).toHaveAttribute('href', photos + '/ai/gallery-1/download');
      await expect(results.locator('.saved-photo').first()).toHaveAttribute('aria-pressed', 'true');
      await results.getByRole('button', { name: language === 'en' ? 'Download on phone' : 'Telefona indir', exact: true }).click();
      await expect.poll(() => booth.deliveries[0]).toEqual({ kind: 'qr', body: { asset_id: 'gallery-1', kind: 'effect' } });
      await results.locator('.create-another').click();
      const saved = page.locator('app-ai-lookbook .saved-action'); await expect(saved).toBeVisible();
      await expect(saved.locator('.saved-previews img')).toHaveCount(3);
      await expect.poll(() => saved.locator('img').evaluateAll(images => images.every(image => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
      const original = await page.locator('app-ai-lookbook .customer-ticket').boundingBox();
      const before = await saved.boundingBox();
      expect(before!.x + before!.width).toBeLessThanOrEqual(original!.x);
      await page.screenshot({ path: testInfo.outputPath('lookbook-with-saved-photos.png') });
      await saved.hover();
      const spacing = await saved.evaluate(button => {
        const border = button.getBoundingClientRect(), text = document.createRange();
        text.selectNodeContents(button); const letters = text.getBoundingClientRect();
        return { left: letters.left - border.left, right: border.right - letters.right, width: border.width, height: border.height };
      });
      expect(spacing.left).toBeGreaterThanOrEqual(16); expect(spacing.right).toBeGreaterThanOrEqual(16);
      expect(spacing.width).toBeCloseTo(before!.width, 0); expect(spacing.height).toBeCloseTo(before!.height, 0);
      await saved.click(); await expect(results).toBeVisible();
      await expect(results.locator('.photo-stage > img')).toHaveAttribute('src', photos + '/ai/gallery-1/preview');
      expect(booth.generations).toHaveLength(0); expect(booth.unexpected).toEqual([]);
    });
  }
}
