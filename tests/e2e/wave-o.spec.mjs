// Wave O e2e: "Things" — object effects. The Effects grid has a Things page with 5 tiles that turn on
// together; the object finder (NanoDet-Plus, 3.8 MB) is fetched from this site only; the Lab has a
// Things row; Clear All turns them off; a failed download says so. (Detection itself needs real
// OpenCV.js and is covered by the unit tests plus a Node run of the real model — see test report.)
import { test, expect } from '@playwright/test';
import { upload, settle } from './util.mjs';
import { openApp, goLive } from './live-helpers.mjs';

const REAL = '/?debug=1';
const lab = (page) => page.evaluate(() => JSON.parse(JSON.stringify(globalThis.__sketchStudio.state.lab.objects)));

test.beforeEach(({ browserName }) => test.skip(browserName !== 'chromium', 'fake camera flags are Chromium-only'));

test('Effects › Things: five tiles, several at once, the finder comes from this site, Clear All', async ({ page }) => {
  const asked = [];
  page.on('request', (r) => asked.push(r.url()));
  await openApp(page, REAL);
  await goLive(page);
  await page.locator('#live-effects').click();
  await page.locator('#effects-tab-things').click();
  await expect(page.locator('#effects-tab-things')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#effects-grid .fx-tile')).toHaveCount(5);
  for (const id of ['labels', 'pets', 'food', 'sparkle', 'tech']) await expect(page.locator(`#fx-thing-${id}`)).toBeVisible();
  await page.locator('#fx-thing-labels').click();
  await page.locator('#fx-thing-food').click();
  await expect(page.locator('#fx-thing-labels')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#fx-thing-pets')).toHaveAttribute('aria-pressed', 'false');
  expect(await lab(page)).toEqual({ on: true, kinds: ['labels', 'food'], strength: 90 });
  await expect(page.locator('#live-effects')).toHaveAccessibleName('Effects, 2 on');
  await expect.poll(() => asked.some((u) => u.endsWith('/vendor/models/object_detection_nanodet_2022nov.onnx')), { timeout: 15_000 }).toBe(true);
  const origin = new URL(page.url()).origin;
  expect(asked.filter((u) => /^https?:/.test(u) && !u.startsWith(origin))).toEqual([]);
  await page.locator('#fx-thing-food').click();
  expect((await lab(page)).kinds).toEqual(['labels']);
  await page.locator('#effects-clear').click();
  expect(await lab(page)).toEqual({ on: false, kinds: [], strength: 90 });
});

test('Things: a download that fails says so on the Things page', async ({ page }) => {
  await page.route('**/vendor/models/object_detection_nanodet_2022nov.onnx', (r) => r.abort('internetdisconnected'));
  await openApp(page, REAL);
  await goLive(page);
  await page.locator('#live-effects').click();
  await page.locator('#effects-tab-things').click();
  await expect(page.locator('#effects-hint')).toHaveText("The object finder couldn't load. Check your connection and open Things again.", { timeout: 15_000 });
});

test('Lab › Face, hands & things: Things row switch and kinds', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  const section = page.locator('#lab-section');
  if (await section.isVisible()) {
    const t = page.locator('#lab-section-toggle');
    if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click();
  } else await page.locator('#studio-lab').click();
  await expect(page.locator('#lab-face-heading')).toHaveText('Face, hands & things');
  await page.locator('#lab-objects').check();
  await expect(page.locator('#lab-objects-controls')).toBeVisible();
  expect((await lab(page)).kinds).toEqual(['labels']);
  await page.locator('#object-kind-pets').check();
  expect((await lab(page)).kinds).toEqual(['labels', 'pets']);
  await page.locator('#lab-objects').uncheck();
  expect((await lab(page)).on).toBe(false);
});
