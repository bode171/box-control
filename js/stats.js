// Statistik einer Szene: Durchschnitt, bester und schwächster Moment, offene Zonen. Reine Funktionen ohne DOM.
import { ZONES, measure, roundResult } from './geometry.js';
import { marksAt, isComplete } from './model.js';

// Zusammenhängende Bereiche mit Werten: [[von, bis], ...]. Kurze Lücken (bis 1 s, Goalie verloren) trennen keine Szene.
export function scenes(project) {
  const hand = project.frames.filter(isComplete).map(f => f.t).sort((a, b) => a - b), tr = project.track;
  if (!tr) return hand.length > 1 ? [[hand[0], hand.at(-1)]] : [];
  const out = [], gap = Math.max(1, tr.step * 2.5);
  const near = hand.filter(t => tr.frames.some(f => Math.abs(f.t - t) <= tr.step * 2.5));
  for (const t of [...tr.frames.map(f => f.t), ...near].sort((a, b) => a - b)) { const l = out[out.length - 1]; if (l && t - l[1] <= gap) l[1] = t; else out.push([t, t]); }
  return out.filter(([a, b]) => b - a >= tr.step * 2);
}
// Szene, in der t liegt, sonst die nächste
export function sceneAt(list, t) {
  const d = ([a, b]) => t < a ? a - t : t > b ? t - b : 0;
  return list.reduce((m, s) => !m || d(s) < d(m) ? s : m, null);
}

// Misst die Szene in gleichen Abständen. Unsichere Bilder zählen zum Durchschnitt, aber nicht als bester oder schwächster Moment.
export function sceneStats(project, from, to, { max = 400 } = {}) {
  const { fps } = project.media, tol = 0.5 / fps, len = to - from, base = project.track ? project.track.step : 1 / fps;
  const n = Math.max(1, Math.round(len / Math.max(base, len / max))), points = [];
  for (let i = 0; i <= n; i++) {
    const t = from + len * i / n, at = marksAt(project, t, tol), v = at.marks && measure(at.marks, { rows: 160, withBlade: project.settings.withBlade });
    points.push(v ? { t, covered: v.covered, open: v.open, zones: v.zones, low: !!at.low } : { t, covered: null });
  }
  const ok = points.filter(q => q.covered !== null); if (!ok.length) return null;
  const sure = ok.filter(q => !q.low), pick = sure.length ? sure : ok, mean = f => ok.reduce((s, q) => s + f(q), 0) / ok.length;
  const avg = roundResult({ covered: mean(q => q.covered), zones: Object.fromEntries(ZONES.map(z => [z, mean(q => q.zones[z])])) }), most = Object.fromEntries(ZONES.map(z => [z, 0]));
  for (const q of ok) { const top = ZONES.reduce((a, b) => q.zones[b] > q.zones[a] ? b : a); if (q.zones[top] >= 0.1) most[top]++; }
  for (const z of ZONES) most[z] = most[z] / ok.length * 100;
  return {
    from, to, points, covered: avg.covered, open: avg.open, zones: avg.zones, most, often: ZONES.reduce((a, b) => most[b] > most[a] ? b : a),
    best: pick.reduce((a, b) => b.covered > a.covered ? b : a), worst: pick.reduce((a, b) => b.covered < a.covered ? b : a),
    unsure: (ok.length - sure.length) / ok.length * 100, missing: (points.length - ok.length) / points.length * 100,
  };
}
