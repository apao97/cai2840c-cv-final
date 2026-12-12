// Wave G accessibility + layout checks for Live (qa-test-engineer): axe on #live, the Add sheet and the
// review sheet (light/dark, phone and wide); screenshots for Sable (no pixel assertions: Sable is still
// tuning .live__message, .live__adjust, .chip.is-in-use, .rec-timer--ending); tray stability on select;
// the collapsed sheet must not scroll at 375 × 667.
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { openApp, goLive, addFilter, record } from './live-helpers.mjs';

const SHOTS = new URL('../screenshots/wave-g/', import.meta.url);
mkdirSync(SHOTS, { recursive: true });
const shot = (page, name) => page.screenshot({ path: new URL(`${name}.png`, SHOTS).pathname, animations: 'disabled' });
const AXE = new URL('../node_modules/axe-core/axe.min.js', import.meta.url).pathname;
async function axe(page, selector) {
  return page.evaluate(async (sel) => {
    const r = await globalThis.axe.run(document.querySelector(sel), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 4) }));
  }, selector);
}

test.describe('axe on Live', () => {
  test.use({ bypassCSP: true });                         // test-only injection of axe-core
  for (const [w, h] of [[390, 844], [1280, 800]]) {
    test(`#live, Add sheet and review sheet: 0 serious/critical (light + dark, ${w}×${h})`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openApp(page);
      await goLive(page);
      await addFilter(page, 'glow', 'y2k');
      await page.locator('.layer-pill__select').first().click();   // select filter 1 (Pencil) → Glow is "In use"
      await page.locator('#style-group-y2k').check();               // show Glow's group (selecting a pill re-shows Sketch)
      await expect(page.locator('.chip.is-in-use')).toHaveCount(1);
      await page.addScriptTag({ path: AXE });
      const found = [];
      for (const scheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        if (w < 800 && (await page.locator('#live-adjust').isVisible())) {
          for (const expanded of ['false', 'true']) {
            if ((await page.locator('#live-adjust').getAttribute('aria-expanded')) !== expanded) await page.locator('#live-adjust').click();
            for (const v of await axe(page, '#live')) found.push({ scheme, where: `#live adjust=${expanded}`, ...v });
          }
        } else {
          for (const v of await axe(page, '#live')) found.push({ scheme, where: '#live', ...v });
        }
        await shot(page, `live-${w}x${h}-${scheme}`);
        await page.locator('#layer-add').click();
        await expect(page.locator('#add-dialog')).toBeVisible();
        for (const v of await axe(page, '#add-dialog')) found.push({ scheme, where: '#add-dialog', ...v });
        await shot(page, `add-sheet-${w}x${h}-${scheme}`);
        await page.keyboard.press('Escape');
      }
      await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
      await record(page, 1200);
      await expect(page.locator('#review-dialog')).toBeVisible({ timeout: 10_000 });
      for (const v of await axe(page, '#review-dialog')) found.push({ scheme: 'light', where: '#review-dialog', ...v });
      await shot(page, `review-${w}x${h}`);
      test.info().annotations.push({ type: 'axe', description: JSON.stringify(found) });
      console.log(`axe Live ${w}x${h}:`, JSON.stringify(found));
      expect(found.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
    });
  }
});

test('selecting a pill does not move the tray; the collapsed sheet does not scroll at 375 × 667', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  await goLive(page);
  await addFilter(page, 'vhs', 'retro');
  await addFilter(page, 'glow', 'y2k');
  const box = () => page.locator('#layer-tray').evaluate((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; });
  const ref = await box();
  const seen = [];
  for (const i of [0, 1, 2]) {
    await page.locator('#layer-tray .layer-pill__select').nth(i).click();
    seen.push(await box());
  }
  test.info().annotations.push({ type: 'tray', description: JSON.stringify({ ref, seen }) });
  for (const b of seen) expect.soft(b, 'tray top/height unchanged when the selection moves').toEqual(ref);
  if (await page.locator('#live-adjust').isVisible()) {
    if ((await page.locator('#live-adjust').getAttribute('aria-expanded')) === 'true') await page.locator('#live-adjust').click();
    const sc = await page.locator('#live-sheet').evaluate((e) => ({ sh: e.scrollHeight, ch: e.clientHeight }));
    test.info().annotations.push({ type: 'sheet', description: JSON.stringify(sc) });
    expect.soft(sc.sh, 'collapsed sheet content fits (no inner scroll)').toBeLessThanOrEqual(sc.ch + 1);
  }
  await shot(page, 'live-375x667-collapsed');
});

test('screenshots for Sable: Live at five sizes, timer near the end, unsupported note, camera-state message', async ({ page }) => {
  for (const [w, h] of [[320, 568], [375, 667], [390, 844], [844, 390], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openApp(page);
    await goLive(page);
    await shot(page, `size-${w}x${h}`);
    if (await page.locator('#live-adjust').isVisible()) {
      await page.locator('#live-adjust').click();
      await shot(page, `size-${w}x${h}-adjust-open`);
      await page.locator('#live-adjust').click();         // close it again: open, it can cover Exit Live (BUG G-02)
    }
    await page.locator('#live-exit').click();
  }
  // ending timer (state forced from the DOM, styles only) and the unsupported line
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await goLive(page);
  await page.evaluate(() => {
    const t = document.getElementById('rec-timer'); t.hidden = false; t.classList.add('rec-timer--ending');
    document.getElementById('rec-time').textContent = '00:52'; document.getElementById('rec-ends').hidden = false;
    document.getElementById('capture-mode').hidden = true; document.getElementById('capture-unsupported').hidden = false;
  });
  await shot(page, 'timer-ending-and-unsupported-390');
  await page.locator('#live-exit').click();
});

test.describe('camera denied', () => {
  test.use({ permissions: [] });
  test('denied camera shows the message with Choose Photo Instead (fake UI auto-accepts, so this forces a NotAllowedError)', async ({ page }) => {
    await page.addInitScript(() => {
      const md = navigator.mediaDevices;
      md.getUserMedia = async () => { throw new DOMException('Permission denied', 'NotAllowedError'); };
    });
    await openApp(page);
    await page.locator('#go-live').click();
    await expect(page.locator('#live-message')).toBeVisible();
    await expect(page.locator('#live-message-text')).toHaveText('Camera is blocked. Use Choose Photo, or allow the camera in site settings.');
    await expect(page.locator('#live-choose')).toBeVisible();
    await expect(page.locator('#shutter')).toHaveAttribute('aria-disabled', 'true');
    await page.screenshot({ path: new URL('camera-denied-1280.png', SHOTS).pathname });
  });
});

for (const [w, h] of [[320, 568], [375, 667], [390, 844]]) {
  test(`Exit Live stays tappable and the sheet stays on screen with Adjust open at ${w}×${h}`, async ({ page }) => {
    // BUG G-02 (Sable): with Adjust open the sheet grows to ~55dvh and covers Exit Live at 320×568 and
    // 375×667 (elementFromPoint at the Exit button = the group switch); at 320×568 the sheet's top is above
    // the viewport (−28 px). 390×844 is fine. Remove test.fail for those sizes when fixed.
    test.fail(w < 390, 'BUG G-02: Adjust sheet covers Exit Live on short phones');
    await page.setViewportSize({ width: w, height: h });
    await openApp(page);
    await goLive(page);
    if ((await page.locator('#live-adjust').getAttribute('aria-expanded')) !== 'true') await page.locator('#live-adjust').click();
    const r = await page.evaluate(() => {
      const b = document.getElementById('live-exit'), x = b.getBoundingClientRect();
      const top = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
      return { exitHit: b.contains(top), sheetTop: Math.round(document.getElementById('live-sheet').getBoundingClientRect().top) };
    });
    expect.soft(r.exitHit, 'Exit Live is the element under its own centre').toBe(true);
    expect.soft(r.sheetTop, 'sheet starts inside the viewport').toBeGreaterThanOrEqual(0);
  });
}
