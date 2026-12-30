import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, newFrame, marksAt, exportProject, importProject, cloneFrames } from '../js/model.js';
import { guessFps, inspectVideo } from '../js/media.js';
const P = (x, y) => ({ x, y }), sq = x => [P(x, 0), P(x + 100, 0), P(x + 100, 100), P(x, 100)];
const frame = (t, x) => Object.assign(newFrame(t), { corners: sq(0), goalie: { lid: 'a', closed: true, pts: sq(x) } });
function demo() { const p = newProject('Test', { kind: 'video', name: 'v.mp4', w: 100, h: 100, duration: 9, fps: 30 }); p.frames = [frame(1, 0), frame(3, 50)]; return p; }

test('Zwischen Markierungen geschätzt, davor und danach keine Werte', () => {
  const p = demo();
  assert.equal(marksAt(p, 1.01, 0.016).kind, 'exact');
  assert.equal(marksAt(p, 0.5, 0.016).kind, 'none'); assert.equal(marksAt(p, 3.5, 0.016).kind, 'none');
  const m = marksAt(p, 2, 0.016); assert.equal(m.kind, 'estimated'); assert.equal(m.marks.goalie.pts[0].x, 25);
});
test('Unfertige Markierungen verfälschen die Schätzung nicht', () => {
  const p = demo(); p.frames.push(newFrame(2.5)); assert.equal(marksAt(p, 2, 0.016).marks.goalie.pts[0].x, 25);
});
test('Export und Import ergeben dieselben Markierungen', async () => {
  const p = demo(), q = importProject(await (await exportProject(p)).text());
  assert.notEqual(q.id, p.id); assert.equal(q.name, 'Test'); assert.deepEqual(q.media, p.media);
  assert.deepEqual(q.frames.map(f => f.goalie.pts), p.frames.map(f => f.goalie.pts));
});
test('Falsche, kaputte und zu neue Dateien werden abgelehnt', async () => {
  for (const t of ['x', '{}', 'null', '{"format":"box-control-projekt","schema":99,"project":{}}', '{"format":"box-control-projekt","schema":1,"project":{}}']) assert.throws(() => importProject(t));
  const d = JSON.parse(await (await exportProject(demo())).text()); d.project.frames[0].corners[0].x = 'böse';
  assert.throws(() => importProject(JSON.stringify(d)), /beschädigt/);
});
test('Rückgängig-Kopie ist unabhängig', () => { const p = demo(), c = cloneFrames(p.frames); c[0].goalie.pts[0].x = 99; assert.equal(p.frames[0].goalie.pts[0].x, 0); });
test('Bildrate wird aus Zeitstempeln erkannt', () => {
  for (const f of [25, 30, 60, 240]) assert.equal(guessFps(Array.from({ length: 14 }, (_, i) => i / f)), f);
  assert.equal(guessFps([0, 1]), 30);
});
test('Grund für nicht lesbare Videos wird erkannt', async () => {
  const box = (type, body) => { const b = Buffer.alloc(8); b.writeUInt32BE(8 + body.length); b.write(type, 4, 'latin1'); return Buffer.concat([b, body]); };
  const stsd = c => box('stsd', Buffer.concat([Buffer.alloc(8), box(c, Buffer.alloc(70))]));
  const mov = (...c) => new Blob([box('ftyp', Buffer.from('qt  ')), box('mdat', Buffer.alloc(500)), box('moov', Buffer.concat(c.map(stsd)))]);
  const is = async (b, want) => assert.equal(await inspectVideo(b), want);
  await is(new Blob([]), 'leer');
  await is(new Blob([Buffer.from('0005160700020000', 'hex'), Buffer.alloc(4080)]), 'begleitdatei');
  await is(mov('mp4a', 'hvc1'), 'hevc'); await is(mov('apcn'), 'prores'); await is(mov('avc1'), 'andere'); await is(new Blob(['kaputt']), 'andere');
});
