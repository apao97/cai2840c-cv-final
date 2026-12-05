import { test, expect } from '@playwright/test';
import { openApp, upload, waitForChange } from './util.mjs';

test('50 consecutive renders: Wasm heap plateaus after warm-up', async ({ page }) => {
  test.setTimeout(180_000);
  await openApp(page);
  await upload(page);
  await waitForChange(page, 0);
  const heaps = await page.evaluate(async () => {
    const { engine, state } = globalThis.__sketchStudio;
    const styles = ['pencil', 'ink', 'charcoal'];
    const out = [];
    for (let i = 0; i < 50; i++) {
      await engine.render(styles[i % 3], { detail: (i * 7) % 101, contrast: (i * 13) % 101, mode: i % 2 ? 'fill' : 'lines' },
        state.photo.preview, { supersede: false });
      out.push(engine.debugHeap());
    }
    return out;
  });
  expect(heaps.every((h) => typeof h === 'number' && h > 0)).toBe(true);
  console.log('heap bytes after renders 1, 10, 25, 50:', heaps[0], heaps[9], heaps[24], heaps[49]);
  expect(heaps[49]).toBeLessThanOrEqual(heaps[9]);    // no growth after warm-up
});
