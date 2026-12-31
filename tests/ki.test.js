import test from 'node:test';
import assert from 'node:assert/strict';
import { bridge, contours, maskToShape, innerPoints, spread } from '../js/mask.js';
import { newProject, newFrame, marksAt, doubts, mergeTrack, exportProject, importProject } from '../js/model.js';
import { NetTracker, apply, plan } from '../js/track.js';
import { measure, defaultZones, signedArea, pointInside } from '../js/geometry.js';
const mask = (w, h, fn) => Uint8Array.from({ length: w * h }, (_, i) => fn(i % w, Math.floor(i / w)) ? 1 : 0);
const box = (x, y, a, b, c, d) => x >= a && x < c && y >= b && y < d;

test('Rechteck mit Loch: Flächen stimmen genau', () => {
  const c = contours(mask(30, 30, (x, y) => box(x, y, 5, 5, 25, 25) && !box(x, y, 10, 10, 14, 15)), 30, 30);
  assert.deepEqual(c.map(k => k.area).sort((a, b) => a - b), [-20, 400]);
});
test('Schräg berührende Pixel und Bildrand', () => {
  const c = contours(mask(4, 4, (x, y) => (x === 0 && y === 0) || (x === 1 && y === 1) || x === 3), 4, 4);
  assert.deepEqual(c.map(k => k.area).sort(), [1, 1, 4]);
});
test('Zufallsmasken: Summe der Flächen = Zahl der Pixel', () => {
  let s = 3; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let k = 0; k < 20; k++) { const m = mask(24, 24, () => r() < 0.5); assert.equal(contours(m, 24, 24).reduce((a, c) => a + c.area, 0), m.reduce((a, b) => a + b, 0)); }
});
test('Kreis: Umriss hat nach dem Glätten fast dieselbe Fläche', () => {
  const s = maskToShape(mask(200, 200, (x, y) => (x - 99.5) ** 2 + (y - 99.5) ** 2 < 6400), 200, 200, { x: 0, y: 0, k: 1 });
  assert.ok(Math.abs(signedArea(s.pts) / (Math.PI * 6400) - 1) < 0.015); assert.ok(s.pts.length < 60);
});
test('Geteilte Maske wird ein Umriss mit derselben Abdeckung', () => {
  // Tor 200x100, zwei Blöcke je 40x100: 40 % abgedeckt
  const s = maskToShape(mask(200, 100, (x, y) => box(x, y, 20, 0, 60, 100) || box(x, y, 100, 0, 140, 100)), 200, 100, { x: 10, y: 20, k: 1 });
  assert.equal(s.parts, 2);
  const r = measure({ corners: [{ x: 10, y: 20 }, { x: 210, y: 20 }, { x: 210, y: 120 }, { x: 10, y: 120 }], goalie: { closed: true, pts: s.pts }, holes: [], zones: defaultZones() });
  assert.ok(Math.abs(r.covered - 40) < 0.6, String(r.covered));
});
test('Kleine Flecken abseits werden weggelassen, leere Maske ergibt nichts', () => {
  assert.equal(maskToShape(mask(100, 100, (x, y) => box(x, y, 10, 10, 60, 60) || box(x, y, 90, 90, 93, 93)), 100, 100, { x: 0, y: 0, k: 2 }).parts, 1);
  assert.equal(maskToShape(new Uint8Array(100), 10, 10, { x: 0, y: 0, k: 1 }), null);
});
test('Innenpunkte liegen im Umriss und nicht im Loch', () => {
  const o = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], h = [{ x: 30, y: 30 }, { x: 70, y: 30 }, { x: 70, y: 70 }, { x: 30, y: 70 }];
  const p = innerPoints(o, [h], 6); assert.equal(p.length, 6);
  for (const q of p) assert.ok(pointInside(q, o) && !pointInside(q, h));
});

// Künstliche Halle: glatte Zufallsstruktur, Kamera bewegt, dreht und zoomt
function scene(X, Y) { let v = 0; for (let i = 1; i < 14; i++) v += Math.sin(X * 0.021 * i * Math.cos(i * 2.4) + Y * 0.019 * i * Math.sin(i * 2.4) + i * i) * 14; return 128 + v; }
function shot(t, block, ox = 0, oy = 0) {
  const w = 400, h = 300, data = new Float32Array(w * h), n = t.a ** 2 + t.b ** 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x + 0.5 + ox - t.x, Y = y + 0.5 + oy - t.y;
    data[y * w + x] = block && block(x + ox, y + oy) ? 20 : scene((t.a * X + t.b * Y) / n, (-t.b * X + t.a * Y) / n);
  }
  return { data, w, h, ox, oy, s: 1 };
}
const net = [{ x: 130, y: 100 }, { x: 270, y: 100 }, { x: 270, y: 195 }, { x: 130, y: 195 }];
const worst = (got, t) => Math.max(...net.map((c, i) => { const p = apply(t, c); return Math.hypot(p.x - got[i].x, p.y - got[i].y); }));
test('Torverfolgung folgt Schwenk, Drehung und Zoom auf unter 1 Pixel', () => {
  const tr = new NetTracker(shot({ a: 1, b: 0, x: 0, y: 0 }), net); let max = 0;
  for (let k = 1; k <= 15; k++) {
    const t = { a: 1 + k * 0.015, b: k * 0.003, x: k * 1.5 - k * 3, y: -k * 2 }, r = tr.step(shot(t, null, k * 2, k));
    assert.ok(r.ok, 'Bild ' + k); max = Math.max(max, worst(r.corners, t));
  }
  assert.ok(max < 1, String(max));
});
test('Torverfolgung übersteht einen Schläger quer durchs Bild', () => {
  const tr = new NetTracker(shot({ a: 1, b: 0, x: 0, y: 0 }), net), t = { a: 1, b: 0, x: 9, y: -6 };
  const r = tr.step(shot(t, (x, y) => Math.abs(x - y * 1.2 - 20) < 22)); assert.ok(r.ok && worst(r.corners, t) < 1);
});
test('Ohne Wiedererkennung meldet die Torverfolgung unsicher', () => {
  const tr = new NetTracker(shot({ a: 1, b: 0, x: 0, y: 0 }), net), r = tr.step(shot({ a: 1, b: 0, x: 0, y: 0 }, () => true));
  assert.equal(r.ok, false); assert.deepEqual(r.corners, net);
});
test('Aus einem Strich werden verteilte Punkte, ein Tipp bleibt ein Punkt', () => {
  const p = spread([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }], 3);
  assert.deepEqual(p.map(q => [Math.round(q.x), Math.round(q.y)]), [[0, 0], [100, 100], [0, 100]]);
  assert.equal(spread([{ x: 5, y: 5 }], 7).length, 1);
});
const trackFrame = (t, x, low = false) => { const q = [{ x, y: 0 }, { x: x + 50, y: 0 }, { x: x + 50, y: 100 }, { x, y: 100 }]; return { t, corners: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], goalie: q, holes: [], low, five: defaultZones().five }; };
function kiProject() {
  const p = newProject('KI', { kind: 'video', name: 'v', w: 100, h: 100, duration: 9, fps: 30 }), f = newFrame(1);
  f.corners = trackFrame(0, 0).corners; f.goalie = { lid: 'h', closed: true, pts: trackFrame(0, 0).goalie }; p.frames = [f];
  p.track = { step: 0.1, frames: [trackFrame(1.1, 10), trackFrame(1.2, 20, true), trackFrame(1.3, 30, true), trackFrame(2, 40)] }; return p;
}
test('KI-Bilder: Handmarkierung hat Vorrang, dazwischen wird gerechnet, Lücken bleiben leer', () => {
  const p = kiProject(), at = t => marksAt(p, t, 0.016);
  assert.equal(at(1).kind, 'exact'); assert.equal(at(1.1).kind, 'ki'); assert.equal(at(1.1).low, false); assert.equal(at(1.2).low, true);
  const m = at(1.15); assert.equal(m.kind, 'ki'); assert.equal(m.low, true);
  assert.ok(Math.abs(measure(m.marks).covered - 50) < 0.5);
  assert.equal(at(1.6).kind, 'none'); assert.equal(at(5).kind, 'none'); assert.equal(at(0.5).kind, 'none');
});
test('Unsichere Stellen werden zusammengefasst und durch Korrektur erledigt', () => {
  const p = kiProject(); assert.deepEqual(doubts(p), [1.2]);
  p.frames.push({ ...p.frames[0], id: 'x', t: 1.25 }); assert.deepEqual(doubts(p), []);
});
test('Neu berechneter Bereich ersetzt nur dort', () => {
  const r = mergeTrack(kiProject().track, [trackFrame(1.22, 5)], [[1.15, 1.35]], 0.1); assert.deepEqual(r.frames.map(f => f.t), [1.1, 1.22, 2]);
});
test('KI-Bilder überstehen Export und Import, kaputte werden abgelehnt', async () => {
  const p = kiProject(), t = await (await exportProject(p)).text(); assert.deepEqual(importProject(t).track, p.track);
  const d = JSON.parse(t); d.project.track.frames[0].goalie[0].x = 'x'; assert.throws(() => importProject(JSON.stringify(d)), /beschädigt/);
});
test('Zeitplan: vor der ersten Markierung rückwärts, danach vorwärts bis zur nächsten', () => {
  const k = [{ t: 1 }, { t: 2 }], r = plan(k, 0, 2.5, 0.25).map(s => [s.key.t, s.times]);
  assert.deepEqual(r, [[1, [0.75, 0.5, 0.25, 0]], [1, [1.25, 1.5, 1.75]], [2, [2.25, 2.5]]]);
  assert.deepEqual(plan(k, 5, 6, 0.1), []);
});

const grid = (w, h, on) => Uint8Array.from({ length: w * h }, (_, i) => on(i % w, Math.floor(i / w)) ? 1 : 0), sum = m => m.reduce((a, b) => a + b, 0);
test('Schläger vor dem Goalie: der Streifen zwischen den Teilen wird geschlossen', () => {
  const m = grid(100, 100, (x, y) => x >= 30 && x < 70 && y >= 10 && y < 90 && !(y >= 45 && y < 53)), r = bridge(m, 100, 100);
  assert.ok(Math.abs(sum(r.mask) - 3200) < 60, String(sum(r.mask))); assert.ok(Math.abs(r.filled - 320 / 2880) < 0.03); assert.equal(sum(m), 2880);
});
test('Lücken in einem Stück und weit entfernte Teile bleiben offen', () => {
  const u = grid(100, 100, (x, y) => y >= 10 && y < 90 && ((x >= 30 && x < 45) || (x >= 53 && x < 70) || (y < 30 && x >= 30 && x < 70)));
  assert.equal(bridge(u, 100, 100).filled, 0);
  const far = grid(100, 100, (x, y) => y >= 40 && y < 60 && (x < 20 || x >= 70)); assert.equal(sum(bridge(far, 100, 100).mask), sum(far));
});
test('KI-Ausschnitt: eng ums Tor, Goalie immer ganz drin, Größe bleibt beim Verfolgen gleich', async () => {
  const { tightCrop } = await import('../js/track.js'), net = [{ x: 800, y: 400 }, { x: 1140, y: 400 }, { x: 1140, y: 626 }, { x: 800, y: 626 }], box = (x, y, w, h) => [{ x, y }, { x: x + w, y: y + h }];
  const c = tightCrop(net, box(900, 380, 180, 240), 1920, 1080); assert.deepEqual([c.w, c.h], [510, 510]); assert.deepEqual([c.x, c.y], [715, 258]);
  const side = tightCrop(net, box(600, 380, 180, 240), 1920, 1080, c.side); assert.equal(side.w, 510); assert.ok(side.x <= 600 - 60 && side.x + side.w >= 780);
  const edge = tightCrop(net, box(10, 380, 150, 240), 1920, 1080, 510); assert.equal(edge.x, 0);
  assert.deepEqual(tightCrop([], [], 640, 360), { x: 0, y: 0, w: 640, h: 360 });
});
