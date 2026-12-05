// src/zip.js produces a valid archive (qa-test-engineer). Validated by parsing it back here
// (local headers, central directory, CRC-32) so no external unzip tool is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createZip, crc32, safeName } from '../../src/zip.js';

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('createZip round-trips names, sizes and CRCs', async () => {
  const files = [
    { name: 'sketches/Café ☕.png', data: new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3])]) },
    { name: 'sketches.json', data: JSON.stringify({ a: 1 }) },
    { name: 'originals/x.jpg', data: new Uint8Array(70000).fill(7) },
  ];
  const zip = new Uint8Array(await (await createZip(files)).arrayBuffer());
  const dv = new DataView(zip.buffer);
  const eocd = zip.length - 22;
  assert.equal(dv.getUint32(eocd, true), 0x06054b50);
  assert.equal(dv.getUint16(eocd + 10, true), 3);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (const f of files) {
    assert.equal(dv.getUint32(p, true), 0x02014b50);
    const crc = dv.getUint32(p + 16, true);
    const size = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true);
    const off = dv.getUint32(p + 42, true);
    assert.equal(dec.decode(zip.subarray(p + 46, p + 46 + nlen)), f.name);
    assert.equal(dv.getUint32(off, true), 0x04034b50);
    const lnlen = dv.getUint16(off + 26, true);
    const data = zip.subarray(off + 30 + lnlen, off + 30 + lnlen + size);
    assert.equal(crc32(data), crc);
    p += 46 + nlen;
  }
});

test('safeName strips path and control characters', () => {
  assert.equal(safeName('a/b\\c:d*?'), 'a-b-c-d-');
  assert.equal(safeName('   '), 'sketch');
});
