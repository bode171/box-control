import test from 'node:test';
import assert from 'node:assert/strict';
import { writeMp4 } from '../js/mp4.js';
import { framePlan, outputSize } from '../js/export.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} statt ${b}`);
const flat = parts => new Uint8Array(parts.flatMap(p => [...p]));
const TREE = ['moov', 'trak', 'edts', 'mdia', 'minf', 'stbl'];
function boxes(b, a = 0, e = b.length, out = {}) {
  const d = new DataView(b.buffer, b.byteOffset);
  while (a < e) { const n = d.getUint32(a), name = String.fromCharCode(...b.slice(a + 4, a + 8)); assert.ok(n >= 8 && a + n <= e, name + ' passt nicht'); out[name] = { at: a, d: new DataView(b.buffer, b.byteOffset + a + 8, n - 8) }; if (TREE.includes(name)) boxes(b, a + 8, a + n, out); a += n; }
  return out;
}
const S = (time, n, key = false) => ({ time, key, data: new Uint8Array(n).fill(n) }), avcC = new Uint8Array([1, 100, 0, 42]);

test('Zeitlupe: Bilder werden wiederholt, das Video dauert entsprechend länger', () => {
  const p = framePlan(1, 2, 30, 0.1); assert.equal(p.times.length, 31); near(p.times[0], 1); near(p.times.at(-1), 2);
  assert.equal(p.repeat, 8); near(p.fps, 24); near(p.total, 31 / 3);
});
test('Normales und schnelles Tempo: höchstens 60 Bilder pro Sekunde', () => {
  assert.equal(framePlan(0, 1, 30, 1).repeat, 1); near(framePlan(0, 1, 30, 1).fps, 30);
  const f = framePlan(0, 2, 60, 4); near(f.fps, 60); near(f.times[1], 4 / 60); near(f.total, 31 / 60); near(framePlan(0, 1, 240, 0.25).fps, 60);
});
test('Größe bleibt unter Full HD und ist gerade', () => {
  assert.deepEqual(outputSize(1920, 1080), { w: 1920, h: 1080 }); assert.deepEqual(outputSize(3840, 2160), { w: 1920, h: 1080 });
  assert.deepEqual(outputSize(1080, 1920), { w: 1080, h: 1920 }); assert.deepEqual(outputSize(577, 1025), { w: 576, h: 1024 });
});
test('MP4: Aufbau, Länge und Lage der Bilder stimmen', () => {
  const b = flat(writeMp4({ samples: [S(0, 5, true), S(0.5, 3), S(1, 4)], avcC, width: 640, height: 360, total: 1.5 })), x = boxes(b);
  assert.equal(x.mdhd.d.getUint32(12), 90000); assert.equal(x.mdhd.d.getUint32(16), 135000); assert.equal(x.ctts, undefined);
  assert.deepEqual([x.stts.d.getUint32(4), x.stts.d.getUint32(8), x.stts.d.getUint32(12)], [1, 3, 45000]);
  assert.deepEqual([0, 1, 2].map(i => x.stsz.d.getUint32(12 + i * 4)), [5, 3, 4]);
  const o = x.stco.d.getUint32(8); assert.equal(o, x.mdat.at + 8); assert.deepEqual([...b.slice(o)], [5, 5, 5, 5, 5, 3, 3, 3, 4, 4, 4, 4]);
  assert.equal(x.tkhd.d.byteLength, 84); assert.equal(x.mvhd.d.byteLength, 100); assert.equal(x.tkhd.d.getUint16(76), 640); assert.equal(x.tkhd.d.getUint16(80), 360);
});
test('MP4: umsortierte Bilder behalten ihre Anzeigezeit', () => {
  const t = [0, 0.3, 0.1, 0.2], x = boxes(flat(writeMp4({ samples: t.map((v, i) => S(v, 2, !i)), avcC, width: 64, height: 64, total: 0.4 })));
  const shift = x.elst.d.getInt32(12), off = []; for (let i = 0; i < x.ctts.d.getUint32(4); i++) for (let k = 0; k < x.ctts.d.getUint32(8 + i * 8); k++) off.push(x.ctts.d.getUint32(12 + i * 8));
  t.forEach((v, i) => near((i * 9000 + off[i] - shift) / 90000, v)); assert.throws(() => writeMp4({ samples: [], avcC, width: 2, height: 2, total: 1 }));
});
