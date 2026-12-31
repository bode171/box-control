// Prüft die Umrisse der KI im Zusammenhang: Ausreißer ausgleichen und die wichtigsten Stellen zum Nachbessern finden.
// Reine Funktionen ohne DOM.
import { interpolateMarks, defaultZones, suggestFive } from './geometry.js';
import { trackMarks, isComplete } from './model.js';

const N = 48;
// Goalie-Fläche als Raster, bezogen auf die Lage des Tors. So stört eine bewegte Kamera den Vergleich nicht.
function raster(f) {
  if (f.goalie.length < 3) return new Uint8Array(N * N);
  const c = f.corners, cx = (c[0].x + c[1].x + c[2].x + c[3].x) / 4, cy = (c[0].y + c[1].y + c[2].y + c[3].y) / 4;
  const w = 2 * Math.max(Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y), 1), m = new Uint8Array(N * N);
  for (const ring of [f.goalie, ...f.holes]) for (let y = 0; y < N; y++) {
    const Y = cy + ((y + 0.5) / N - 0.5) * w, xs = [];
    for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; if ((a.y > Y) !== (b.y > Y)) xs.push(((a.x + (Y - a.y) / (b.y - a.y) * (b.x - a.x) - cx) / w + 0.5) * N - 0.5); }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.max(0, Math.ceil(xs[i])); x <= Math.min(N - 1, xs[i + 1]); x++) m[y * N + x] ^= 1;
  }
  return m;
}
const iou = (a, b) => { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { i += a[k] & b[k]; u += a[k] | b[k]; } return u ? i / u : 1; };
// Übereinstimmung zweier KI-Bilder, 0 bis 1
export const similarity = (f, g) => iou(raster(f), raster(g));

function between(a, b, t) {
  const m = interpolateMarks(trackMarks(a, defaultZones()), trackMarks(b, defaultZones()), (t - a.t) / (b.t - a.t)), r = p => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
  return { goalie: m.goalie.pts.map(r), holes: m.holes.filter(Boolean).map(h => h.pts.map(r)) };
}
// Ein oder zwei Bilder, die nicht zu ihren Nachbarn passen, obwohl die Nachbarn sich einig sind, werden aus ihnen berechnet.
export function repairTrack(track) {
  if (!track || track.frames.length < 3) return { track, fixed: 0 };
  const src = track.frames, R = src.map(raster), out = [...src], near = Math.min(0.4, track.step * 3.5); let fixed = 0;
  for (let i = 1; i < src.length - 1; i++) for (const n of [1, 2]) {
    const j = i + n; if (j >= src.length || src[j].t - src[i - 1].t > near) break;
    const same = iou(R[i - 1], R[j]); if (same < 0.78) continue;
    const odd = [...Array(n)].every((_, k) => Math.max(iou(R[i + k], R[i - 1]), iou(R[i + k], R[j])) < same - 0.1);
    if (!odd) continue;
    for (let k = 0; k < n; k++) {
      const f = src[i + k], g = { ...f, ...between(src[i - 1], src[j], f.t), low: src[i - 1].low || src[j].low };
      g.five = suggestFive({ corners: g.corners, goalie: { closed: true, pts: g.goalie }, holes: g.holes.map(pts => ({ closed: true, pts })), zones: defaultZones() });
      out[i + k] = g; fixed++;
    }
    i += n; break;
  }
  return { track: fixed ? { ...track, frames: out } : track, fixed };
}

// Unsichere Stellen, wichtigste zuerst. t: das auffälligste Bild, from/to: der Bereich.
// Geprüfte Stellen (in der Nähe einer Markierung von Hand) zählen nicht mehr.
export function spots(project, max = 3) {
  const tr = project.track; if (!tr) return [];
  const hand = project.frames.filter(isComplete), list = []; let cur = null, prev = null;
  tr.frames.forEach((f, i) => {
    if (!f.low || hand.some(u => Math.abs(u.t - f.t) <= tr.step * 1.5)) return;
    if (!cur || f.t - prev > tr.step * 2.5) list.push(cur = { from: f.t, to: f.t, t: f.t, score: 0, top: -1 });
    const a = tr.frames[i - 1], b = tr.frames[i + 1], close = g => g && Math.abs(g.t - f.t) <= tr.step * 2.5;
    const odd = 1 - Math.min(close(a) ? similarity(f, a) : 1, close(b) ? similarity(f, b) : 1);
    if (odd > cur.top) { cur.top = odd; cur.t = f.t; }
    cur.score += 0.1 + odd; cur.to = prev = f.t;
  });
  return list.sort((a, b) => b.score - a.score).slice(0, max).map(({ top, ...s }) => s);
}
// Stand einer Stelle beim Prüfen: 'fixed' von Hand verbessert, 'ok' bestätigt, sonst 'open'. Wird immer aus dem Projekt
// abgelesen, damit Rückgängig von selbst stimmt.
export function spotState(project, s) {
  const tr = project.track; if (!tr) return 'open';
  if (project.frames.some(f => isComplete(f) && f.t >= s.from - tr.step && f.t <= s.to + tr.step)) return 'fixed';
  return tr.frames.some(f => f.low && f.t >= s.from - 1e-6 && f.t <= s.to + 1e-6) ? 'open' : 'ok';
}
// Bereiche, die nach Korrekturen noch neu gerechnet werden müssen (project.redo: Zeiten der verbesserten Bilder).
// Überlappende Bereiche werden zusammengelegt.
export function pendingRanges(project) {
  const list = (project.redo || []).filter(t => project.frames.some(f => isComplete(f) && Math.abs(f.t - t) < 1e-3)).map(t => redoRange(project, t)).filter(Boolean).sort((a, b) => a[0] - b[0]), out = [];
  for (const r of list) { const l = out[out.length - 1]; if (l && r[0] < l[1] - 1e-6) l[1] = Math.max(l[1], r[1]); else out.push([...r]); }
  return out;
}
// Nach einer Korrektur bei t: Welches Stück muss neu gerechnet werden? null, wenn dort nichts berechnet ist.
export function redoRange(project, t) {
  const tr = project.track; if (!tr) return null;
  const F = tr.frames.filter(f => Math.abs(f.t - t) <= 1.5 + tr.step), pad = 0.3; if (!F.some(f => Math.abs(f.t - t) <= tr.step * 2.5)) return null;
  const hand = project.frames.filter(isComplete).map(f => f.t).filter(u => Math.abs(u - t) > 1e-3), low = F.filter(f => f.low).map(f => f.t);
  const reach = d => { let e = t; for (const u of low.filter(v => (v - t) * d >= 0).sort((a, b) => (a - b) * d)) { if ((u - e) * d > Math.max(0.35, tr.step * 2.5)) break; e = u; } return e + d * pad; };
  const a = Math.max(tr.frames[0].t, reach(-1), ...hand.filter(u => u < t)), b = Math.min(tr.frames.at(-1).t, reach(1), ...hand.filter(u => u > t));
  return [Math.max(0, a), b];
}
// Szene mit der Länge len um die Markierung: ein Drittel davor, zwei Drittel danach.
export function scene(t, len, duration) {
  const l = Math.min(len, duration), a = Math.min(Math.max(0, t - l / 3), duration - l);
  return [a, a + l];
}
