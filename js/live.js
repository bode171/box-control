// Planung der Live-Anzeige: Was muss die KI als Nächstes rechnen, in welchem Abstand, und wie schnell darf das Video laufen?
// Reine Funktionen ohne DOM.
import { isComplete, trackMarks } from './model.js';

export const MAX_GAP = 0.25, MIN_RATE = 0.07;          // Edge und Chrome spielen nicht langsamer als 0,0625-fach

// Ab "from" prüfen, wie weit schon Werte da sind (front) und von welchem Bild (key) bis wohin (end) gerechnet werden muss.
// start weicht von from ab, wenn an der Stelle keine Werte möglich sind: Dann beginnt es bei der nächsten Markierung.
export function nextJob(project, from, duration, fps) {
  const hand = project.frames.filter(isComplete).sort((a, b) => a.t - b.t), tr = project.track, lim = tr ? tr.step * 2.5 : 0, eps = 1e-4;
  const pts = [...hand.map(f => ({ t: f.t, f, low: false, hand: true })), ...(tr ? tr.frames.map(f => ({ t: f.t, f, low: f.low, hand: false })) : [])].sort((a, b) => a.t - b.t);
  if (!hand.length) return null;
  let i = pts.length - 1; while (i >= 0 && pts[i].t > from + eps) i--;
  const next = pts[i + 1], covered = i >= 0 && (from - pts[i].t <= eps || (next && next.t - pts[i].t <= lim + eps));
  let start = from;
  if (!covered) {
    const good = pts.filter(p => !p.low), before = good.filter(p => p.t <= from + eps).pop(), key = before || good[0];
    start = key.t; i = pts.indexOf(key);
  }
  while (pts[i + 1] && pts[i + 1].t - pts[i].t <= lim + eps) i++;
  const front = pts[i].t;
  if (front >= duration - 3 / fps - 0.05) return { start, front: duration, done: true };
  // Möglichst von einem sicheren Bild aus weiterrechnen, aber nicht weit zurückgehen.
  let k = i; while (k > 0 && pts[k].low && front - pts[k - 1].t <= 1) k--;
  if (pts[k].low) k = i;
  const p = pts[k], after = pts[i + 1];
  const zones = hand.reduce((m, f) => Math.abs(f.t - p.t) < Math.abs(m.t - p.t) ? f : m).zones;
  return { start, front, done: false, key: p.hand ? p.f : { ...trackMarks(p.f, zones), t: p.t }, end: after ? after.t : duration, open: !after };
}

// Abstand der KI-Bilder in Sekunden: so fein, wie es das Gerät beim gewünschten Tempo schafft. ms = Rechenzeit je Bild.
export function liveStep(ms, speed, fps) {
  const n = Math.ceil(ms / 1000 * speed * fps * 1.1 - 1e-6);
  return Math.min(Math.max(1, Math.round(fps * MAX_GAP)), Math.max(1, Math.round(fps / 60), n)) / fps;
}
// Zeitpunkte von key bis end. step() wird vor jedem Bild neu gefragt.
export function* liveTimes(key, end, open, fps, step) {
  const last = open ? end - 1.5 / fps : end - 0.6 / fps;
  for (let t = key.t; ;) {
    const n = t + step();
    if (n >= last) { if (open && last - t > 0.6 / fps) yield last; return; }
    yield t = n;
  }
}
// Tempo des sichtbaren Videos. lead = Vorsprung der KI in Videosekunden. 0 heißt: kurz warten.
export function liveRate({ lead, step, ms, speed, fps, waiting, ready }) {
  if (ready) return speed;
  if (lead <= 1.5 / fps || (waiting && lead < step * 1.6)) return 0;
  return Math.max(MIN_RATE, Math.min(speed, step / (ms / 1000) * Math.min(2, lead / (step * 1.5))));
}
