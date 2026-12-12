import { test, expect } from '@playwright/test';
import { openApp } from './util.mjs';

test('another tab bumps the schema: this tab closes its connection and shows a reload banner', async ({ context }) => {
  const a = await context.newPage();
  await openApp(a);
  await a.evaluate(() => globalThis.__sketchStudio.db.openDB());
  const b = await context.newPage();
  await b.goto('/favicon.svg');
  const version = await b.evaluate(() => new Promise((res, rej) => {
    const r = indexedDB.open('sketch-studio', 2);
    r.onsuccess = () => { const v = r.result.version; r.result.close(); res(v); };
    r.onerror = () => rej(r.error);
    r.onblocked = () => res('blocked');
  }));
  expect(version).toBe(2);                         // not blocked forever: tab A closed its connection
  await expect(a.locator('#banner')).toContainText('updated in another tab');
  // cleanup so other tests start from v1
  await b.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('sketch-studio'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
});

test('reset while another tab will not let go: "blocked" banner, no endless spinner', async ({ context }) => {
  const a = await context.newPage();
  await openApp(a);
  const b = await context.newPage();
  await b.goto('/favicon.svg');
  await b.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('sketch-studio');
    r.onsuccess = () => { globalThis.__hold = r.result; r.result.onversionchange = () => {}; res(); };
  }));
  await a.locator('#open-repair').click();
  await a.locator('#repair-reset').click();
  await a.locator('#confirm-ok').click();
  await expect(a.locator('#banner')).toContainText('Close other LensLab Studio tabs');
  await b.evaluate(() => globalThis.__hold.close());
  await a.waitForEvent('load');                    // reset finishes and the page reloads
});
