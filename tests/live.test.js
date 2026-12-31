import test from 'node:test';
import assert from 'node:assert/strict';
import { nextJob, liveStep, liveTimes, liveRate, MIN_RATE } from '../js/live.js';
import { newFrame, newShape, newProject, mergeTrack } from '../js/model.js';

const net = [{ x: 0, y: 0 }, { x: 183, y: 0 }, { x: 183, y: 122 }, { x: 0, y: 122 }], box = [{ x: 50, y: 20 }, { x: 130, y: 20 }, { x: 130, y: 122 }, { x: 50, y: 122 }];
const mark = t => Object.assign(newFrame(t), { corners: net, goalie: newShape(box, true) });
const kiF = (t, low = false) => ({ t, corners: net, goalie: box, holes: [], five: { lt: .4, lb: .4, rt: .6, rb: .6 }, low });
const project = (marks, track) => { const p = newProject('x', { kind: 'video', w: 183, h: 122, duration: 10, fps: 30 }); p.frames = marks.map(mark); p.track = track ? { step: 0.1, frames: track } : null; return p; };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} statt ${b}`);

test('Live: ohne Markierung gibt es nichts zu tun', () => assert.equal(nextJob(project([]), 0, 10, 30), null));
test('Live: beginnt bei der Markierung, wenn an der Stelle keine Werte möglich sind', () => {
  let j = nextJob(project([2]), 5, 10, 30); near(j.start, 2); near(j.key.t, 2); near(j.end, 10); assert.ok(j.open);
  j = nextJob(project([2]), 0, 10, 30); near(j.start, 2);
  j = nextJob(project([2]), 2, 10, 30); near(j.start, 2);
});
test('Live: rechnet nur bis zur nächsten Markierung und dort neu weiter', () => {
  const p = project([2, 4]); let j = nextJob(p, 2, 10, 30); near(j.end, 4); assert.equal(j.open, false);
  j = nextJob(p, 4, 10, 30); near(j.key.t, 4); near(j.end, 10);
});
test('Live: Fertiges wird nicht noch einmal gerechnet', () => {
  const list = Array.from({ length: 20 }, (_, i) => kiF(2.1 + i * 0.1)), p = project([2], list);
  const j = nextJob(p, 2.55, 10, 30); near(j.start, 2.55); near(j.front, 4); near(j.key.t, 4); near(j.end, 10);
  assert.equal(nextJob(project([2], Array.from({ length: 79 }, (_, i) => kiF(2.1 + i * 0.1))), 3, 10, 30).done, true);
});
test('Live: geht bei unsicherem Ende auf das letzte sichere Bild zurück, höchstens 1 Sekunde', () => {
  const list = Array.from({ length: 20 }, (_, i) => kiF(2.1 + i * 0.1, i > 16)), j = nextJob(project([2], list), 2, 10, 30);
  near(j.key.t, 3.7); near(j.front, 4);
  near(nextJob(project([2], Array.from({ length: 30 }, (_, i) => kiF(2.1 + i * 0.1, true))), 2, 10, 30).key.t, 5);
});
test('Live: jeder Auftrag bringt voran, bis das Video fertig ist', () => {
  const p = project([1, 3]); let from = 1, n = 0;
  for (; n < 20; n++) {
    const j = nextJob(p, from, 10, 30); if (j.done) break; assert.ok(j.end > from);
    p.track = mergeTrack(p.track, [...liveTimes(j.key, j.end, j.open, 30, () => 0.2)].map(t => kiF(t)), [[j.key.t + 1e-3, j.end - 1e-3]], 0.2); from = j.open ? j.start : j.end;
  }
  assert.ok(n <= 3); assert.equal(nextJob(p, 1, 10, 30).done, true);
});
test('Live: Abstand richtet sich nach Rechenzeit und Tempo', () => {
  near(liveStep(1300, 1, 30), 8 / 30);                  // langsamer PC: höchstens eine Viertelsekunde
  near(liveStep(1300, 0.1, 30), 5 / 30);
  near(liveStep(50, 0.25, 30), 1 / 30);                 // schnelles Gerät: jedes Bild
  near(liveStep(10, 0.1, 240), 4 / 240);
});
test('Live: Video wartet auf die KI und läuft nie schneller als gewünscht', () => {
  const o = { step: 0.25, ms: 1300, speed: 0.25, fps: 30, waiting: false, ready: false };
  assert.equal(liveRate({ ...o, lead: 0.02 }), 0);
  assert.equal(liveRate({ ...o, lead: 0.3, waiting: true }), 0);
  near(liveRate({ ...o, lead: 0.375 }), 0.25 / 1.3);
  assert.equal(liveRate({ ...o, lead: 5 }), 0.25);
  assert.equal(liveRate({ ...o, lead: 0.06, ms: 9000 }), MIN_RATE);
  assert.equal(liveRate({ ...o, lead: 0, ready: true, speed: 0.5 }), 0.5);
});
