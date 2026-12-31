// Projektmodell: ein Projekt hat ein Medium und beliebig viele markierte Bilder ("frames").
// project.track: von der KI verfolgte Bilder { step, frames: [{ t, corners, goalie, holes, five, low }] }, nach Zeit sortiert
// und nie verändert, nur ersetzt. Markierungen von Hand haben immer Vorrang.
// project.redo: Zeiten verbesserter Bilder, deren Umgebung die KI noch neu rechnen muss.
// Offen für später: project.events nimmt Live-Tagging auf (v1.2).
import { APP_VERSION } from './config.js';
import { defaultZones, interpolateMarks, isValidNet } from './geometry.js';

export const FORMAT = 'box-control-projekt';
export const SCHEMA = 1;
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function newProject(name, media) {
  return { id: uid(), name, created: Date.now(), updated: Date.now(), media, frames: [], track: null, redo: [], events: [], settings: { withBlade: true } };
}
export function newFrame(t, image = null) {
  return { id: uid(), t, image, corners: [], puck: null, goalie: null, blade: null, holes: [], zones: defaultZones() };
}
export const newShape = (pts = [], closed = false) => ({ lid: uid(), source: 'hand', closed, pts });
export const isComplete = f => isValidNet(f.corners) && !!f.goalie && f.goalie.closed;
export const isEmpty = f => !f.corners.length && !f.puck && !f.goalie && !f.blade && !f.holes.length;

// Kopie für Rückgängig: Bilder (Blobs) werden nur weitergereicht, nicht kopiert.
export function cloneFrames(frames) {
  return frames.map(({ image, ...rest }) => ({ ...JSON.parse(JSON.stringify(rest)), image }));
}

const line = pts => ({ lid: null, source: 'ki', closed: true, pts });
export function trackMarks(f, zones) {
  const z = zones || defaultZones();
  return { corners: f.corners, puck: null, goalie: line(f.goalie), blade: null, holes: f.holes.map(line), zones: { ...z, five: z.auto ? f.five : z.five } };
}
// Neue KI-Bilder einsetzen: spans sind die neu berechneten Bereiche [von, bis].
export function mergeTrack(old, frames, spans, step) {
  const keep = old ? old.frames.filter(f => !spans.some(([a, b]) => f.t >= a - 1e-6 && f.t <= b + 1e-6)) : [];
  const all = [...keep, ...frames].sort((a, b) => a.t - b.t);
  return all.length ? { step: Math.max(step, keep.length ? old.step : 0), frames: all } : null;
}
// Zusammenhängende unsichere Stellen, je das erste Bild. Von Hand geprüfte Bilder zählen nicht mehr.
export function doubts(project) {
  const tr = project.track, out = []; if (!tr) return out;
  let last = -Infinity;
  for (const f of tr.frames) {
    if (!f.low || project.frames.some(u => Math.abs(u.t - f.t) <= tr.step * 1.5 && isComplete(u))) continue;
    if (f.t - last > tr.step * 2.5) out.push(f.t);
    last = f.t;
  }
  return out;
}
function around(list, t) {                              // letzter Eintrag <= t und erster danach
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].t <= t) lo = m + 1; else hi = m; }
  return lo;
}

// Welche Markierung gilt zum Zeitpunkt t? kind: 'exact' | 'ki' | 'estimated' | 'none', low: KI unsicher
export function marksAt(project, t, tol) {
  let exact = null;
  for (const f of project.frames) if (Math.abs(f.t - t) <= tol && (!exact || Math.abs(f.t - t) < Math.abs(exact.t - t))) exact = f;
  if (exact) return { kind: 'exact', marks: exact, frame: exact };
  const done = project.frames.filter(isComplete).sort((a, b) => a.t - b.t);
  const i = around(done, t); let a = done[i - 1], b = done[i], ka = false, kb = false;
  const tr = project.track;
  if (tr) {
    const near = done.reduce((m, f) => !m || Math.abs(f.t - t) < Math.abs(m.t - t) ? f : m, null), zones = near && near.zones;
    const free = f => !done.some(u => Math.abs(u.t - f.t) < tr.step * 0.6), n = around(tr.frames, t);
    let p = n - 1, q = n;
    while (p >= 0 && !free(tr.frames[p])) p--;
    while (q < tr.frames.length && !free(tr.frames[q])) q++;
    const fa = tr.frames[p], fb = tr.frames[q];
    const hit = [fa, fb].find(f => f && Math.abs(f.t - t) <= tol);
    if (hit) return { kind: 'ki', low: hit.low, marks: trackMarks(hit, zones), frame: null };
    if (fa && (!a || fa.t > a.t)) { a = { ...trackMarks(fa, zones), t: fa.t, low: fa.low }; ka = true; }
    if (fb && (!b || fb.t < b.t)) { b = { ...trackMarks(fb, zones), t: fb.t, low: fb.low }; kb = true; }
    if (a && b && (ka || kb) && b.t - a.t <= tr.step * 2.5) return { kind: 'ki', low: !!(a.low || b.low), marks: interpolateMarks(a, b, (t - a.t) / (b.t - a.t)), frame: null };
    if (ka || kb) return { kind: 'none', marks: null, frame: null };   // Lücke neben KI-Bildern: Goalie verloren oder noch nicht berechnet
  }
  if (!a || !b) return { kind: 'none', marks: null, frame: null };
  return { kind: 'estimated', marks: interpolateMarks(a, b, (t - a.t) / (b.t - a.t)), frame: null };
}

const toDataUrl = blob => new Promise((ok, no) => {
  const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob);
});
function toBlob(url) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(url || '');
  if (!m) return null;
  return new Blob([Uint8Array.from(atob(m[2]), c => c.charCodeAt(0))], { type: m[1] });
}

export async function exportProject(p) {
  const frames = [];
  for (const f of p.frames) frames.push({ ...f, image: f.image ? await toDataUrl(f.image) : null });
  return new Blob([JSON.stringify({ format: FORMAT, schema: SCHEMA, appVersion: APP_VERSION, project: { ...p, frames } })], { type: 'application/json' });
}

// Importierte Dateien werden streng geprüft, damit kaputte Dateien keine kaputten Projekte erzeugen.
export function importProject(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('Die Datei ist keine gültige Projektdatei.'); }
  if (!d || d.format !== FORMAT || !d.project) throw new Error('Die Datei ist keine Projektdatei dieser App.');
  if (!(d.schema <= SCHEMA)) throw new Error('Die Projektdatei stammt aus einer neueren App-Version. Bitte App aktualisieren.');
  const bad = () => { throw new Error('Die Projektdatei ist beschädigt.'); };
  const num = (v, lo = -1e6, hi = 1e6) => typeof v === 'number' && v >= lo && v <= hi ? v : bad();
  const arr = (v, max) => Array.isArray(v) && v.length <= max ? v : bad();
  const str = (v, d) => typeof v === 'string' ? v.slice(0, 200) : d;
  const pt = p => p ? { x: num(p.x), y: num(p.y) } : bad();
  const shape = s => s ? { lid: str(s.lid, uid()), source: str(s.source, 'hand'), closed: !!s.closed && s.pts.length >= 3, pts: arr(s.pts, 20000).map(pt) } : null;
  const s = d.project, m = s.media || bad();
  if (m.kind !== 'image' && m.kind !== 'video') bad();
  const p = newProject(str(s.name, 'Importiertes Projekt'), {
    kind: m.kind, name: str(m.name, ''), w: num(m.w, 1, 2e4), h: num(m.h, 1, 2e4),
    duration: num(m.duration || 0, 0), fps: num(m.fps || 30, 1, 1000),
  });
  p.created = num(s.created, 0, 1e15);
  p.settings.withBlade = !s.settings || s.settings.withBlade !== false;
  p.events = Array.isArray(s.events) ? s.events : [];
  p.frames = arr(s.frames, 5000).map(f => {
    const z = f.zones || defaultZones(), n = newFrame(num(f.t, 0), toBlob(f.image));
    n.corners = arr(f.corners, 4).map(pt);
    n.puck = f.puck ? pt(f.puck) : null;
    n.goalie = shape(f.goalie); n.blade = shape(f.blade); n.holes = arr(f.holes || [], 200).map(h => shape(h) || bad());
    if (!z.five) bad();
    n.zones = { midX: num(z.midX, 0, 1), midY: num(z.midY, 0, 1), auto: !!z.auto, five: { lt: num(z.five.lt, 0, 1), lb: num(z.five.lb, 0, 1), rt: num(z.five.rt, 0, 1), rb: num(z.five.rb, 0, 1) } };
    return n;
  }).sort((a, b) => a.t - b.t);
  if (s.track) {
    const line = v => { const l = arr(v, 20000).map(pt); return l.length >= 3 ? l : bad(); };
    const four = v => { const l = arr(v, 4).map(pt); return isValidNet(l) ? l : bad(); };
    const fr = arr(s.track.frames, 50000).map(f => ({ t: num(f.t, 0), corners: four(f.corners), goalie: line(f.goalie), holes: arr(f.holes || [], 200).map(line), low: !!f.low,
      five: f.five ? { lt: num(f.five.lt, 0, 1), lb: num(f.five.lb, 0, 1), rt: num(f.five.rt, 0, 1), rb: num(f.five.rb, 0, 1) } : bad() })).sort((a, b) => a.t - b.t);
    p.track = fr.length ? { step: num(s.track.step, 0.001, 10), frames: fr } : null;
  }
  p.redo = Array.isArray(s.redo) ? arr(s.redo, 5000).map(t => num(t, 0)) : [];
  if (m.kind === 'image' && !(p.frames[0] && p.frames[0].image)) bad();
  return p;
}
