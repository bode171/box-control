import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../js/geometry.js';

const P = (x, y) => ({ x, y });
const shape = (...xy) => ({ closed: true, pts: xy.map(([x, y]) => P(x, y)) });
const box = (x0, y0, x1, y1) => shape([x0, y0], [x1, y0], [x1, y1], [x0, y1]);
const FLAT = [P(0, 0), P(300, 0), P(300, 200), P(0, 200)];           // 300 x 200 Pixel = ganzes Tor
const five = { lt: 0.5, lb: 0.5, rt: 0.5, rb: 0.5 };
const marks = (goalie, extra = {}) => ({ corners: FLAT, puck: null, goalie, blade: null, holes: [], zones: { midX: 0.5, midY: 0.5, five, auto: false }, ...extra });
const near = (a, b, tol = 0.1) => assert.ok(Math.abs(a - b) <= tol, `${a} statt ${b}`);
const sum = r => g.ZONES.reduce((s, k) => s + r.zones[k], 0);

test('Goalie verdeckt genau die linke Hälfte: 50 %', () => {
  const r = g.measure(marks(box(0, 0, 150, 200)));
  near(r.covered, 50); near(r.zones.ul, 0); near(r.zones.ur, 25); near(r.zones.lr, 25); near(sum(r), r.open, 1e-9);
});
test('Goalie verdeckt alles / steht ganz daneben', () => {
  near(g.measure(marks(box(-50, -50, 400, 300))).covered, 100);
  const r = g.measure(marks(box(400, 0, 500, 200)));
  near(r.covered, 0); for (const k of ['ul', 'ur', 'll', 'lr']) near(r.zones[k], 25);
});
test('Teile außerhalb des Tors zählen nicht', () => near(g.measure(marks(box(-100, -100, 150, 100))).covered, 25));
test('Dreieck: halbe Fläche', () => near(g.measure(marks(shape([0, 0], [300, 200], [0, 200]))).covered, 50));
test('Loch ist offen, Zone stimmt', () => {
  const r = g.measure(marks(box(0, 0, 300, 200), { holes: [box(30, 20, 90, 70)] }));   // 60*50 / 60000 = 5 %
  near(r.open, 5); near(r.zones.ul, 5);
});
test('Schlägerkelle: zuschaltbar, Überlappung zählt nur einmal', () => {
  const m = marks(box(0, 0, 150, 200), { blade: box(120, 160, 210, 200) });             // neu: 60*40 = 4 %
  near(g.measure(m).covered, 54); near(g.measure(m, { withBlade: false }).covered, 50);
});
test('5-Hole: Lücke zwischen zwei Beinen', () => {
  // Rumpf oben, zwei Beine, Lücke 40 x 80 Pixel = 5,33 %
  const body = shape([90, 0], [210, 0], [210, 200], [170, 200], [170, 120], [130, 120], [130, 200], [90, 200]);
  const m = marks(body); m.zones.five = g.suggestFive(m);
  const r = g.measure(m);
  near(r.zones.five, 40 * 80 / 600); near(r.zones.ll, 15); near(r.zones.lr, 15); near(r.zones.ul, 15); near(sum(r), r.open, 1e-9);
});
test('5-Hole stimmt auch bei schrägen Beinen und seitlichem Goalie', () => {
  // umgekehrtes V: Lücke ist ein Dreieck mit Grundseite 80, Höhe 80 = 5,33 %
  const v = shape([60, 0], [100, 0], [160, 200], [120, 200], [80, 120], [40, 200], [0, 200]);
  const m = marks(v); m.zones.five = g.suggestFive(m);
  near(g.measure(m).zones.five, 80 * 80 / 2 / 600, 0.15);
});
test('Zonengrenzen verschieben ändert die Aufteilung, nicht die Summe', () => {
  const m = marks(box(400, 0, 500, 200));
  m.zones = { midX: 0.25, midY: 0.4, five: { lt: 0.4, lb: 0.2, rt: 0.6, rb: 0.8 }, auto: false };
  const r = g.measure(m);
  near(r.zones.ul, 10); near(r.zones.ur, 30); near(r.zones.five, 24); near(r.zones.ll, 18); near(r.zones.lr, 18); near(sum(r), 100, 1e-6);
});
test('Perspektive: halbes Tor bleibt 50 %, obwohl es im Bild schräg ist', () => {
  const quad = [P(100, 80), P(500, 150), P(480, 360), P(120, 420)];
  const h = g.homography([P(0, 0), P(g.NET_W, 0), P(g.NET_W, g.NET_H), P(0, g.NET_H)], quad);
  const at = (u, v) => { const p = g.project(h, P(u * g.NET_W, v * g.NET_H)); return [p.x, p.y]; };
  const m = marks(shape(at(0, 0), at(0.5, 0), at(0.5, 1), at(0, 1)), { corners: quad });
  near(g.measure(m).covered, 50);
  const px = Math.abs(g.signedArea(m.goalie.pts) / g.signedArea(quad)) * 100;
  assert.ok(px > 52, 'im Bild selbst wären es mehr als 50 %: ' + px);
});
test('Sehr schräge Kamera und weit herausragender Umriss bleiben stabil', () => {
  const quad = [P(100, 0), P(300, 80), P(300, 160), P(100, 300)];
  near(g.measure(marks(box(-5000, -5000, 9000, 9000), { corners: quad })).covered, 100);
});
test('Umrissrichtung und Selbstüberschneidung stören nicht', () => {
  const b = box(0, 0, 150, 200); b.pts.reverse(); near(g.measure(marks(b)).covered, 50);
  near(g.measure(marks(shape([0, 0], [300, 200], [300, 0], [0, 200]))).covered, 50);
});
test('Ecken: sortieren, verdrehte Tore und fehlende Umrisse ablehnen', () => {
  assert.deepEqual(g.orderCorners([FLAT[2], FLAT[0], FLAT[3], FLAT[1]]), FLAT);
  assert.equal(g.measure(marks(box(0, 0, 9, 9), { corners: [FLAT[0], FLAT[2], FLAT[1], FLAT[3]] })), null);
  assert.equal(g.measure(marks(null)), null);
  assert.equal(g.measure(marks({ closed: false, pts: FLAT })), null);
});
test('Gerundete Werte gehen exakt auf', () => {
  const r = g.roundResult({ covered: 33.34, open: 66.66, zones: { ul: 13.34, ur: 13.34, ll: 13.34, five: 13.32, lr: 13.32 } });
  const t = v => Math.round(v * 10);
  assert.equal(g.ZONES.reduce((s, k) => s + t(r.zones[k]), 0), t(r.open)); assert.equal(t(r.open) + t(r.covered), 1000);
});
test('Zwischenbild: verschobener Umriss liegt in der Mitte', () => {
  const a = marks(box(0, 0, 100, 200)), b = marks(box(100, 0, 200, 200));
  for (const lid of [undefined, 'x']) {
    a.goalie.lid = b.goalie.lid = lid;
    const m = g.interpolateMarks(a, b, 0.5), r = g.measure(m);
    near(r.covered, 100 / 3, 0.6); near(g.centroid(m.goalie.pts).x, 100, 1);
  }
});
test('Zwischenbild: gewanderte Kamera, Loch und Kelle nur in einem Bild', () => {
  const a = marks(box(0, 0, 100, 200), { holes: [box(20, 20, 60, 60)], blade: box(100, 180, 140, 200) });
  const b = marks(box(20, 0, 120, 200), { corners: FLAT.map(p => P(p.x + 20, p.y)) });
  const m = g.interpolateMarks(a, b, 0.5);
  near(m.corners[0].x, 10, 1e-9);
  near(g.measure(m, { withBlade: false }).covered, 100 / 3 - 40 * 40 / 4 / 600, 0.6);
  near(g.measure(m).covered, 100 / 3 - 40 * 40 / 4 / 600 + 40 * 20 / 4 / 600, 0.6);
});
