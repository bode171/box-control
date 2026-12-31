import test from 'node:test';
import assert from 'node:assert/strict';
import { similarity, repairTrack, spots, redoRange, scene } from '../js/quality.js';
import { newProject, newFrame, newShape } from '../js/model.js';

const five = { lt: 0.4, lb: 0.4, rt: 0.6, rb: 0.6 }, rect = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const F = (t, x = 60, w = 60, low = false, cam = 0) => ({ t, corners: rect(cam, 0, 183, 122), goalie: rect(x + cam, 10, w, 110), holes: [], five, low });
const project = frames => { const p = newProject('x', { kind: 'video', w: 400, h: 300, duration: 10, fps: 30 }); p.track = { step: 0.1, frames }; return p; };
const mark = t => ({ ...newFrame(t), corners: rect(0, 0, 183, 122), goalie: newShape(rect(60, 10, 60, 110), true) });
const width = f => Math.max(...f.goalie.map(p => p.x)) - Math.min(...f.goalie.map(p => p.x));

test('Vergleich: gleich = 1, halbe Breite = rund 0,5, Kamerabewegung zählt nicht', () => {
  assert.equal(similarity(F(0), F(1)), 1); assert.equal(similarity(F(0), F(1, 60, 60, false, 40)), 1);
  assert.ok(Math.abs(similarity(F(0), F(1, 60, 30)) - 0.5) < 0.06); assert.equal(similarity(F(0, 0, 40), F(1, 120, 40)), 0);
});
test('Einzelner Ausreißer wird aus den Nachbarn berechnet, das Original bleibt unverändert', () => {
  const p = project([F(0), F(0.1), F(0.2, 60, 20, true), F(0.3), F(0.4)]), r = repairTrack(p.track);
  assert.equal(r.fixed, 1); assert.ok(Math.abs(width(r.track.frames[2]) - 60) < 1); assert.equal(r.track.frames[2].low, false); assert.equal(width(p.track.frames[2]), 20);
});
test('Zwei Ausreißer nebeneinander werden ausgeglichen, drei nicht', () => {
  assert.equal(repairTrack(project([F(0), F(0.1, 60, 20), F(0.2, 60, 20), F(0.3)]).track).fixed, 2);
  assert.equal(repairTrack(project([F(0), F(0.1, 60, 20), F(0.2, 60, 20), F(0.3, 60, 20), F(0.4)]).track).fixed, 0);
});
test('Echte Bewegung und weit entfernte Bilder bleiben, wie sie sind', () => {
  assert.equal(repairTrack(project([0, 1, 2, 3, 4].map(i => F(i / 10, 20 + i * 25))).track).fixed, 0);
  assert.equal(repairTrack(project([F(0), F(1, 60, 20), F(2)]).track).fixed, 0); assert.equal(repairTrack(null).track, null);
});
test('Wichtigste Stelle zuerst, höchstens drei, geprüfte zählen nicht', () => {
  const p = project(Array.from({ length: 60 }, (_, i) => F(i / 10, 60, i === 20 ? 15 : 60, [5, 19, 20, 21, 35, 50].includes(i))));
  const s = spots(p); assert.equal(s.length, 3); assert.ok(Math.abs(s[0].t - 2) < 0.11); assert.deepEqual([s[0].from, s[0].to], [1.9, 2.1]);
  p.frames = [mark(2)]; assert.ok(spots(p).every(x => Math.abs(x.t - 2) > 0.5)); assert.equal(spots(p).length, 3);
});
test('Nach der Korrektur wird nur die Stelle mit etwas Rand neu gerechnet', () => {
  const p = project(Array.from({ length: 60 }, (_, i) => F(i / 10, 60, 60, i >= 19 && i <= 23)));
  const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${a} statt ${b}`));
  near(redoRange(p, 2), [1.6, 2.6]); p.frames = [mark(2), mark(2.4)]; near(redoRange(p, 2), [1.6, 2.4]);
  assert.equal(redoRange(p, 9), null); near(redoRange(p, 0), [0, 0.3]);
});
test('Szene liegt um die Markierung und bleibt im Video', () => {
  assert.deepEqual(scene(4, 3, 12), [3, 6]); assert.deepEqual(scene(0.5, 3, 12), [0, 3]); assert.deepEqual(scene(11.9, 3, 12), [9, 12]); assert.deepEqual(scene(1, 20, 12), [0, 12]);
});
