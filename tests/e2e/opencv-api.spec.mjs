// Wave F: confirm the OpenCV.js functions/constants the 12 new styles rely on exist IN THE WORKER
// (qa-test-engineer). Meaningful only with the real vendor/opencv-4.13.0/opencv.js; with
// OPENCV_STUB=1 it checks the stub (proves the test code, not OpenCV).
import { test, expect } from '@playwright/test';
import { openApp, upload, waitForChange } from './util.mjs';

const STUB = process.env.OPENCV_STUB === '1';

test(`Wave F cv API exists in the worker (${STUB ? 'STUB, not real OpenCV' : 'real OpenCV.js 4.13.0'})`, async ({ page }) => {
  await openApp(page);
  const worker = page.workers().find((w) => w.url().includes('sketch.worker.js'));
  expect(worker, 'sketch worker running').toBeTruthy();
  const api = await worker.evaluate(() => {
    const c = self.cv && self.cv.Mat ? self.cv : self.Module;
    const fn = (n) => typeof c[n] === 'function';
    const num = (n) => (typeof c[n] === 'number' ? c[n] : null);
    const out = {
      resize: fn('resize'), copyMakeBorder: fn('copyMakeBorder'), putText: fn('putText'), GaussianBlur: fn('GaussianBlur'),
      // Wave H1 (Draft pack + X-ray): applyColorMap is optional (views.js falls back to a LUT).
      bilateralFilter: fn('bilateralFilter'), findContours: fn('findContours'), drawContours: fn('drawContours'), erode: fn('erode'),
      MatVector: typeof c.MatVector === 'function', applyColorMap: fn('applyColorMap'),
      THRESH_BINARY_INV: num('THRESH_BINARY_INV'), RETR_LIST: num('RETR_LIST'), RETR_EXTERNAL: num('RETR_EXTERNAL'), CHAIN_APPROX_NONE: num('CHAIN_APPROX_NONE'),
      matFromArray: fn('matFromArray'), MatZeros: typeof (c.Mat && c.Mat.zeros) === 'function', MatOnes: typeof (c.Mat && c.Mat.ones) === 'function',
      INTER_NEAREST: num('INTER_NEAREST'), INTER_LINEAR: num('INTER_LINEAR'), INTER_AREA: num('INTER_AREA'),
      BORDER_CONSTANT: num('BORDER_CONSTANT'), FONT_HERSHEY_SIMPLEX: num('FONT_HERSHEY_SIMPLEX'), LINE_AA: num('LINE_AA'),
    };
    // Argument shapes styles.js uses: plain-array Scalar, {x,y} Point, Size(k,1), exact dsize.
    const trash = [];
    const t = (m) => (trash.push(m), m);
    try {
      const src = t(c.matFromArray(4, 6, c.CV_8UC4, new Array(4 * 6 * 4).fill(100)));
      const r = t(new c.Mat()); const sz = t(new c.Size(3, 2));
      c.resize(src, r, sz, 0, 0, out.INTER_AREA ?? 3); out.resizeDims = `${r.cols}x${r.rows}`;
      const b = t(new c.Mat()); c.copyMakeBorder(src, b, 1, 3, 2, 2, out.BORDER_CONSTANT ?? 0, [246, 243, 235, 255]);
      out.borderDims = `${b.cols}x${b.rows}`; out.borderPixel = Array.from(b.data.slice(0, 4)).join(',');
      const g = t(new c.Mat()); const k = t(new c.Size(5, 1)); c.GaussianBlur(src, g, k, 0, 0, c.BORDER_DEFAULT); out.blurK1 = g.cols === 6;
      if (out.putText && out.MatZeros) {
        const z = t(c.Mat.zeros(30, 120, c.CV_8UC1));
        c.putText(z, "'26 12 05", { x: 4, y: 24 }, out.FONT_HERSHEY_SIMPLEX ?? 0, 0.6, [255, 255, 255, 255], 1, out.LINE_AA ?? 16, false);
        let lit = 0; for (const v of z.data) if (v > 0) lit++; out.putTextLitPixels = lit;
      }
      // Wave H1: the Linework call shapes — bilateralFilter on 1 channel, findContours into a MatVector,
      // get(i) returns a deletable Mat, 6-argument drawContours with a plain-array colour and LINE_AA.
      const g1 = t(c.matFromArray(20, 20, c.CV_8UC1, new Array(400).fill(0).map((_, i) => ((i % 20) > 5 && (i % 20) < 14 && i > 100 && i < 300 ? 255 : 0))));
      const bf = t(new c.Mat()); c.bilateralFilter(g1, bf, 5, 60, 5, c.BORDER_DEFAULT); out.bilateralOk = bf.rows === 20;
      const vec = t(new c.MatVector()), hier = t(new c.Mat());
      c.findContours(g1, vec, hier, out.RETR_LIST ?? 1, out.CHAIN_APPROX_NONE ?? 1);
      out.contours = vec.size();
      if (out.contours > 0) { const c0 = vec.get(0); out.contour0Rows = c0.rows; c0.delete(); }
      const canvas = t(c.Mat.zeros(20, 20, c.CV_8UC1));
      c.drawContours(canvas, vec, -1, [255, 255, 255, 255], 1, out.LINE_AA ?? 16);
      let ink = 0; for (const v of canvas.data) if (v) ink++; out.drawnPixels = ink;
      const k3 = t(c.Mat.ones(3, 3, c.CV_8U)), er = t(new c.Mat()); c.erode(g1, er, k3); out.erodeOk = er.rows === 20;
      const at = t(new c.Mat()); c.adaptiveThreshold(g1, at, 255, c.ADAPTIVE_THRESH_MEAN_C, out.THRESH_BINARY_INV ?? 1, 7, 4); out.adaptiveInvOk = at.rows === 20;
    } catch (e) { out.error = String(e && e.message || e); }
    finally { for (const m of trash) try { m.delete(); } catch (_) {} }
    return out;
  });
  test.info().annotations.push({ type: 'cv-api', description: JSON.stringify(api) });
  console.log('cv API in worker:', JSON.stringify(api));
  expect(api.error).toBeUndefined();
  expect(api).toMatchObject({ resize: true, copyMakeBorder: true, putText: true, GaussianBlur: true, matFromArray: true, MatZeros: true,
    INTER_NEAREST: 0, INTER_LINEAR: 1, INTER_AREA: 3, BORDER_CONSTANT: 0, FONT_HERSHEY_SIMPLEX: 0, LINE_AA: 16,
    resizeDims: '3x2', borderDims: '10x8', borderPixel: '246,243,235,255', blurK1: true });
  expect(api.putTextLitPixels).toBeGreaterThan(30);
  expect(api).toMatchObject({ bilateralFilter: true, findContours: true, drawContours: true, erode: true, MatVector: true,
    THRESH_BINARY_INV: 1, RETR_LIST: 1, RETR_EXTERNAL: 0, CHAIN_APPROX_NONE: 1, bilateralOk: true, erodeOk: true, adaptiveInvOk: true });
  expect(api.contours).toBeGreaterThanOrEqual(1);
  expect(api.contour0Rows).toBeGreaterThan(4);
  expect(api.drawnPixels).toBeGreaterThan(10);
  test.info().annotations.push({ type: 'applyColorMap', description: String(api.applyColorMap) });   // optional: report only
});

test(`Polaroid and Digicam render through the worker (${STUB ? 'STUB' : 'real OpenCV'})`, async ({ page }) => {
  await openApp(page);
  await upload(page, 800, 600);
  await waitForChange(page, 0);
  const r = await page.evaluate(async () => {
    const { engine, state } = globalThis.__sketchStudio;
    const t0 = performance.now();
    const p = await engine.render('polaroid', { detail: 50, contrast: 50 }, state.photo.preview, { supersede: false });
    const t1 = performance.now();
    const d = await engine.render('digicam', { detail: 50, contrast: 50, mode: 'stamp', stampText: "'26 12 05" }, state.photo.preview, { supersede: false });
    const c = await engine.render('digicam', { detail: 50, contrast: 50, mode: 'clean' }, state.photo.preview, { supersede: false });
    let changed = 0; for (let i = 0; i < d.data.length; i += 4) if (d.data[i] !== c.data[i] || d.data[i + 2] !== c.data[i + 2]) changed++;
    return { polaroid: `${p.width}x${p.height}`, polaroidMs: Math.round(t1 - t0), stampChangedPx: changed };
  });
  console.log('render check:', JSON.stringify(r));
  expect(r.polaroid).toBe('872x780');
  expect(r.stampChangedPx).toBeGreaterThan(100);
});
