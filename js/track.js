// Verfolgt das Tor, wenn sich die Kamera bewegt: markante Stellen rund ums Tor werden von Bild zu Bild
// wiedergefunden (Lucas-Kanade), daraus folgt Verschiebung, Drehung und Zoom. Reine Funktionen ohne DOM.
// Graubild: { data, w, h, ox, oy, s } mit Bildpixel = (Medium - o) * s
import { pointInside, isValidNet } from './geometry.js';
const LEVELS = 3, R = 6;

function half(g) {
  const w = g.w >> 1, h = g.h >> 1, d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * 2 * g.w + x * 2; d[y * w + x] = (g.data[i] + g.data[i + 1] + g.data[i + g.w] + g.data[i + g.w + 1]) / 4; }
  return { data: d, w, h, ox: g.ox, oy: g.oy, s: g.s / 2 };
}
const pyramid = g => { const p = [g]; for (let i = 1; i < LEVELS; i++) p.push(half(p[i - 1])); return p; };
function sample(g, X, Y) {
  const x = (X - g.ox) * g.s - 0.5, y = (Y - g.oy) * g.s - 0.5, a = Math.floor(x), b = Math.floor(y);
  if (a < 0 || b < 0 || a >= g.w - 1 || b >= g.h - 1) return NaN;
  const i = b * g.w + a, u = x - a, v = y - b, d = g.data;
  return (d[i] * (1 - u) + d[i + 1] * u) * (1 - v) + (d[i + g.w] * (1 - u) + d[i + g.w + 1] * u) * v;
}

// Ähnlichkeitsabbildung { a, b, x, y }: X' = a*X - b*Y + x, Y' = b*X + a*Y + y
export const IDENT = { a: 1, b: 0, x: 0, y: 0 };
export const apply = (t, p) => ({ x: t.a * p.x - t.b * p.y + t.x, y: t.b * p.x + t.a * p.y + t.y });
export function fitSimilarity(pairs) {
  const n = pairs.length; let px = 0, py = 0, qx = 0, qy = 0;
  for (const [p, q] of pairs) { px += p.x / n; py += p.y / n; qx += q.x / n; qy += q.y / n; }
  let den = 0, a = 0, b = 0;
  for (const [p, q] of pairs) { const u = p.x - px, v = p.y - py, r = q.x - qx, s = q.y - qy; den += u * u + v * v; a += u * r + v * s; b += u * s - v * r; }
  if (den < 1e-9) return null;
  a /= den; b /= den;
  return { a, b, x: qx - a * px + b * py, y: qy - b * px - a * py };
}
function robustFit(pairs, tol) {
  if (pairs.length < 6) return null;
  let seed = 7, best = [];
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
  const inliers = t => pairs.filter(([p, q]) => { const r = apply(t, p); return Math.hypot(r.x - q.x, r.y - q.y) < tol; });
  for (let i = 0; i < 200; i++) {
    const t = fitSimilarity([pairs[rnd(pairs.length)], pairs[rnd(pairs.length)]]);
    if (!t || Math.hypot(t.a, t.b) < 0.5 || Math.hypot(t.a, t.b) > 2) continue;
    const l = inliers(t); if (l.length > best.length) best = l;
  }
  if (best.length < 6) return null;
  for (let i = 0; i < 2; i++) { const l = inliers(fitSimilarity(best)); if (l.length < 6) return null; best = l; }
  return { t: fitSimilarity(best), n: best.length };
}

export class NetTracker {
  constructor(gray, corners, outline) { this.rebase(pyramid(gray), corners, outline); }

  rebase(pyr, corners, outline) {
    this.ref = pyr; this.base = corners; this.t = IDENT;
    const g = pyr[0], xs = corners.map(c => c.x), ys = corners.map(c => c.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), W = x1 - x0, H = y1 - y0;
    const L = x0 - W * 0.35, T = y0 - H * 0.6, cw = W * 1.7 / 18, ch = H * 1.65 / 14, r = 3 / g.s;
    this.feats = [];
    for (let j = 0; j < 14; j++) for (let i = 0; i < 18; i++) {
      let best = null, top = 60;                       // Mindestkontrast, sonst wäre es nur Rauschen
      for (let v = 0; v < 5; v++) for (let u = 0; u < 5; u++) {
        const p = { x: L + (i + (u + 0.5) / 5) * cw, y: T + (j + (v + 0.5) / 5) * ch };
        if (outline && pointInside(p, outline)) continue;
        let xx = 0, xy = 0, yy = 0;
        for (let b = -r; b <= r * 1.01; b += r / 2) for (let a = -r; a <= r * 1.01; a += r / 2) {
          const X = p.x + a, Y = p.y + b, e = 1 / g.s, gx = sample(g, X + e, Y) - sample(g, X - e, Y), gy = sample(g, X, Y + e) - sample(g, X, Y - e);
          xx += gx * gx; xy += gx * gy; yy += gy * gy;
        }
        const s = (xx + yy) / 2 - Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy);
        if (s > top) { top = s; best = p; }
      }
      if (best) this.feats.push(best);
    }
  }

  // Sucht die Stelle p des Bezugsbildes im neuen Bild, ausgehend von der letzten bekannten Lage.
  find(p, pyr) {
    let q = apply(this.t, p); const { a, b } = this.t;
    for (let l = LEVELS - 1; l >= 0; l--) {
      const A = this.ref[l], B = pyr[l], e = 1 / A.s, T = [];
      let xx = 0, xy = 0, yy = 0;
      for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) {
        const X = p.x + u * e, Y = p.y + v * e, c = sample(A, X, Y), gx = (sample(A, X + e, Y) - sample(A, X - e, Y)) / 2, gy = (sample(A, X, Y + e) - sample(A, X, Y - e)) / 2;
        if (!(gx === gx && gy === gy && c === c)) { if (l) { T.length = 0; break; } return null; }
        T.push([u * e, v * e, c, gx, gy]); xx += gx * gx; xy += gx * gy; yy += gy * gy;
      }
      if (T.length < (2 * R + 1) ** 2) continue;
      const det = xx * yy - xy * xy; if (det < 1e-3) { if (l) continue; return null; }
      let err = 0;
      for (let k = 0; k < 12; k++) {
        let bx = 0, by = 0, mean = 0; const D = [];
        for (const [u, v, c] of T) { const d = sample(B, q.x + a * u - b * v, q.y + b * u + a * v) - c; if (d !== d) return null; D.push(d); mean += d; }
        mean /= T.length; err = 0;                     // Helligkeitsunterschied herausrechnen
        T.forEach((s, i) => { const d = D[i] - mean; bx += d * s[3]; by += d * s[4]; err += Math.abs(d); });
        const du = (yy * bx - xy * by) / det * e, dv = (xx * by - xy * bx) / det * e;
        q = { x: q.x - (a * du - b * dv), y: q.y - (b * du + a * dv) };
        if (Math.hypot(du, dv) * A.s < 0.02) break;
      }
      if (l === 0 && err / T.length > 18) return null;
    }
    return q;
  }

  // Liefert { corners, ok }. ok = false: zu wenig wiedererkannt, die letzte Lage bleibt stehen.
  step(gray, outline) {
    const pyr = pyramid(gray), pairs = [];
    for (const f of this.feats) { const q = this.find(f, pyr); if (q) pairs.push([f, q]); }
    const fit = robustFit(pairs, 1.6 / gray.s), ok = !!fit && fit.n >= Math.max(8, this.feats.length * 0.15);
    if (ok) this.t = fit.t;
    const corners = this.base.map(c => apply(this.t, c)), z = Math.hypot(this.t.a, this.t.b);
    const share = ok ? fit.n / this.feats.length : 0;
    // Bezugsbild erneuern, sobald sich die Ansicht stark geändert hat, sonst nicht: das hält den Fehler klein.
    if (ok && (z > 1.15 || z < 0.87 || share < 0.35)) this.rebase(pyr, corners, outline);
    return { corners, ok, share };
  }
}

// Zeiten, die von den Markierungen aus berechnet werden: vor der ersten rückwärts, danach jeweils vorwärts.
export function plan(keys, from, to, step) {
  const list = [], k = keys.filter(f => f.t >= from - 1e-6 && f.t <= to + 1e-6).sort((a, b) => a.t - b.t);
  if (!k.length) return list;
  const run = (key, end, dir) => { const times = []; for (let i = 1; ; i++) { const t = key.t + dir * i * step; if (dir > 0 ? t > end - step * 0.4 : t < end - 1e-6) break; times.push(t); } if (times.length) list.push({ key, times }); };
  run(k[0], Math.max(0, from), -1);
  k.forEach((f, i) => run(f, i + 1 < k.length ? k[i + 1].t : to + step * 0.4, 1));
  return list;
}

// Enger Ausschnitt nur für die KI: Je größer der Goalie darin ist, desto mehr Einzelheiten sieht sie.
// Die Größe bleibt während einer Verfolgung gleich, die Lage folgt dem Tor und rückt nach, wenn der Goalie an den Rand kommt.
export function tightCrop(corners, pts, w, h, size = 0) {
  const box = l => { const x = l.map(p => p.x), y = l.map(p => p.y); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; };
  if (!isValidNet(corners)) return { x: 0, y: 0, w, h };
  const n = box(corners), g = pts && pts.length ? box(pts) : n, F = 1.5;
  const side = size || Math.round(Math.max(F * (n[2] - n[0]), F * 1.5 * (n[3] - n[1]), 1.45 * (g[2] - g[0]), 1.45 * (g[3] - g[1])));
  const place = (lo, hi, a, b, max) => {
    const len = Math.min(max, side), m = Math.min(len * 0.14, Math.max(0, (len - (b - a)) / 2)); let p = (lo + hi - len) / 2;
    p = Math.min(a - m, Math.max(b + m - len, p));
    return [Math.round(Math.min(max - len, Math.max(0, p))), len];
  };
  const [x, cw] = place(n[0], n[2], g[0], g[2], w), [y, ch] = place(n[1], n[3], g[1], g[3], h);
  return { x, y, w: cw, h: ch, side };
}
