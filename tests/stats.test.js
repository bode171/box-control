import test from 'node:test';
import assert from 'node:assert/strict';
import { scenes, sceneAt, sceneStats } from '../js/stats.js';
import { spots, spotState, pendingRanges } from '../js/quality.js';
import { newProject, newFrame, newShape, exportProject, importProject } from '../js/model.js';

const near = (a, b, e = 0.05) => assert.ok(Math.abs(a - b) < e, `${a} statt ${b}`);
const five = { lt: 0.4, lb: 0.4, rt: 0.6, rb: 0.6 }, rect = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const F = (t, w, low = false) => ({ t, corners: rect(0, 0, 200, 100), goalie: rect(0, 0, w, 100), holes: [], five, low });
const project = frames => { const p = newProject('x', { kind: 'video', w: 400, h: 300, duration: 20, fps: 10 }); p.track = { step: 0.1, frames }; return p; };
const mark = (t, w = 100) => ({ ...newFrame(t), corners: rect(0, 0, 200, 100), goalie: newShape(rect(0, 0, w, 100), true) });
const line = (n, f, t0 = 0) => Array.from({ length: n }, (_, i) => f(t0 + i / 10, i));

test('Goalie deckt links die Hälfte: 50 % abgedeckt, offen ist nur rechts und die halbe Mitte', () => {
  const s = sceneStats(project(line(11, t => F(t, 100))), 0, 1);
  near(s.covered, 50); near(s.open, 50); near(s.zones.ul, 0); near(s.zones.ll, 0); near(s.zones.ur, 25); near(s.zones.five, 5); near(s.zones.lr, 20);
  near(Object.values(s.zones).reduce((a, b) => a + b, 0), s.open); assert.equal(s.often, 'ur'); near(s.most.ur, 100); near(s.unsure, 0); near(s.missing, 0);
});
test('Durchschnitt, bester und schwächster Moment', () => {
  const s = sceneStats(project(line(11, (t, i) => F(t, 40 + i * 10))), 0, 1);   // 20 % bis 70 %
  near(s.covered, 45); near(s.best.covered, 70); near(s.best.t, 1); near(s.worst.covered, 20); near(s.worst.t, 0); assert.equal(s.points.length, 11);
});
test('Unsichere Bilder werden nicht zum schwächsten Moment', () => {
  const s = sceneStats(project(line(11, (t, i) => F(t, i === 5 ? 10 : 100, i === 5))), 0, 1);
  near(s.worst.covered, 50); near(s.unsure, 100 / 11, 0.1);
});
test('Szenen: kurze Lücke bleibt eine Szene mit fehlenden Werten, lange Lücke trennt', () => {
  const p = project([...line(11, t => F(t, 100)), ...line(11, t => F(t, 100), 1.8), ...line(11, t => F(t, 100), 6)]), l = scenes(p);
  assert.equal(l.length, 2); near(l[0][0], 0); near(l[0][1], 2.8); near(l[1][0], 6); near(l[1][1], 7);
  assert.ok(sceneStats(p, ...l[0]).missing > 10); assert.equal(sceneAt(l, 5), l[1]); assert.equal(sceneAt(l, 1.4), l[0]); assert.equal(sceneAt([], 1), null);
});
test('Ohne KI zählt der Bereich zwischen den markierten Bildern', () => {
  const p = project([]); p.track = null; assert.deepEqual(scenes(p), []); p.frames = [mark(1, 60), mark(3, 100)];
  assert.deepEqual(scenes(p), [[1, 3]]); const s = sceneStats(p, 1, 3); near(s.covered, 40, 0.3);   // Zwischenformen wachsen nicht ganz gleichmäßig (39,84), dazu die Rundung
  assert.equal(sceneStats(p, 5, 6), null);
});
test('Stand der Stellen: offen, bestätigt, verbessert, und zurück beim Rückgängigmachen', () => {
  const p = project(line(60, (t, i) => F(t, 100, i === 20 || i === 40))), l = spots(p).sort((a, b) => a.t - b.t);
  assert.deepEqual(l.map(s => spotState(p, s)), ['open', 'open']); p.frames = [mark(2)]; assert.deepEqual(l.map(s => spotState(p, s)), ['fixed', 'open']);
  const old = p.track; p.track = { ...old, frames: old.frames.map(f => ({ ...f, low: false })) }; assert.equal(spotState(p, l[1]), 'ok'); p.track = old; p.frames = []; assert.equal(spotState(p, l[0]), 'open');
});
test('Alle Korrekturen werden zusammen gerechnet, nahe Bereiche nur einmal', async () => {
  const p = project(line(60, (t, i) => F(t, 100, i === 20 || i === 22 || i === 45))); p.frames = [mark(2), mark(2.2), mark(4.5)]; p.redo = [2, 2.2, 4.5, 5.5];
  const r = pendingRanges(p); for (let i = 1; i < r.length; i++) assert.ok(r[i][0] >= r[i - 1][1] - 1e-6); assert.ok(r[0][0] < 2 && r.at(-1)[1] > 4.5 && r.at(-1)[0] > 4);
  p.frames = []; assert.deepEqual(pendingRanges(p), []); delete p.redo; assert.deepEqual(pendingRanges(p), []);
});
test('Offene Neuberechnungen überstehen Export und Import', async () => {
  globalThis.FileReader ||= class {}; const p = project(line(5, t => F(t, 100))); p.redo = [0.2];
  assert.deepEqual(importProject(await (await exportProject(p)).text()).redo, [0.2]);
});
