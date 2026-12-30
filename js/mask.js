// Wandelt die Pixelmaske der KI in Umriss und Löcher um. Reine Funktionen ohne DOM.
import { signedArea, simplify, pointInside, segmentDistance } from './geometry.js';

const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];

// Läuft an den Pixelkanten entlang. Außenränder haben positive, Löcher negative Fläche.
export function contours(mask, w, h) {
  const seen = new Uint8Array(w * h), out = [];
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] > 0;
  for (let y0 = 0; y0 < h; y0++) for (let x0 = 0; x0 < w; x0++) {
    if (!mask[y0 * w + x0]) continue;
    // Jeder Rand hat waagrechte Kanten: Es reicht, bei Ober- (0) und Unterkanten (2) zu starten.
    for (const d0 of [0, 2]) {
      if (seen[y0 * w + x0] >> d0 & 1 || on(x0, y0 + (d0 ? 1 : -1))) continue;
      const pts = [];
      let x = x0, y = y0, d = d0;
      do {
        seen[y * w + x] |= 1 << d;
        const l = (d + 3) % 4, ax = x + DX[d], ay = y + DY[d], bx = ax + DX[l], by = ay + DY[l];
        let n = d;
        // Eckpunkt am Ende der Kante d des Pixels (x,y)
        const ex = x + (d === 0 || d === 1 ? 1 : 0), ey = y + (d === 1 || d === 2 ? 1 : 0);
        if (on(ax, ay)) { if (on(bx, by)) { x = bx; y = by; n = l; } else { x = ax; y = ay; } } else n = (d + 1) % 4;
        pts.push({ x: ex, y: ey });
        d = n;
      } while (x !== x0 || y !== y0 || d !== d0);
      out.push({ pts, area: signedArea(pts) });
    }
  }
  return out;
}

// Treppenstufen glätten: Mitten der einzelnen Pixelkanten nehmen, dann vereinfachen.
function smooth(pts, eps) {
  const mid = pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; });
  let far = 0, d = -1;
  mid.forEach((p, i) => { const v = Math.hypot(p.x - mid[0].x, p.y - mid[0].y); if (v > d) { d = v; far = i; } });
  const a = simplify(mid.slice(0, far + 1), eps), b = simplify([...mid.slice(far), mid[0]], eps);
  const out = [...a, ...b.slice(1, -1)];
  return out.length >= 3 ? out : pts;
}

// Mehrere Teile (z. B. vom Schläger des Schützen getrennt) mit einem Steg der Breite 0 zu einem Umriss verbinden.
export function joinParts(parts) {
  let cur = parts[0];
  const rest = parts.slice(1);
  while (rest.length) {
    let best = null, d = Infinity;
    rest.forEach((r, k) => cur.forEach((p, i) => r.forEach((q, j) => { const v = (p.x - q.x) ** 2 + (p.y - q.y) ** 2; if (v < d) { d = v; best = [k, i, j]; } })));
    const [k, i, j] = best, r = rest.splice(k, 1)[0];
    cur = [...cur.slice(0, i + 1), ...r.slice(j), ...r.slice(0, j + 1), ...cur.slice(i)];
  }
  return cur;
}

// Ergebnis in Bildpixeln des Mediums: { pts, holes, area, parts } oder null.
// map: { x, y, k } mit Bild = x + Maske * k
export function maskToShape(mask, w, h, map, eps = 1.1) {
  const all = contours(mask, w, h), outer = all.filter(c => c.area > 0).sort((a, b) => b.area - a.area);
  if (!outer.length || outer[0].area < 40) return null;
  const keep = outer.filter(c => c.area >= outer[0].area * 0.03), min = outer[0].area * 0.003;
  const holes = all.filter(c => -c.area >= Math.max(12, min) && keep.some(k => pointInside({ x: c.pts[0].x + 0.01, y: c.pts[0].y + 0.01 }, k.pts) || pointInside({ x: c.pts[0].x - 0.01, y: c.pts[0].y - 0.01 }, k.pts)));
  const conv = pts => pts.map(p => ({ x: map.x + p.x * map.k, y: map.y + p.y * map.k }));
  const area = (keep.reduce((s, c) => s + c.area, 0) + holes.reduce((s, c) => s + c.area, 0)) * map.k ** 2;
  return { pts: conv(joinParts(keep.map(c => smooth(c.pts, eps)))), holes: holes.map(c => conv(smooth(c.pts, eps))), area, parts: keep.length };
}

// Wählt aus einem Strich n möglichst weit verteilte Punkte.
export function spread(path, n) {
  const dense = [];
  path.forEach((p, i) => { const q = path[i + 1]; if (!q) return dense.push(p); const m = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 6)); for (let k = 0; k < m; k++) dense.push({ x: p.x + (q.x - p.x) * k / m, y: p.y + (q.y - p.y) * k / m }); });
  const out = [dense[0]];
  while (out.length < n) {
    let best = null, s = 4;
    for (const c of dense) { const d = Math.min(...out.map(o => Math.hypot(o.x - c.x, o.y - c.y))); if (d > s) { s = d; best = c; } }
    if (!best) break;
    out.push(best);
  }
  return out;
}

// Verteilt n Punkte im Inneren eines Umrisses, mit Abstand zum Rand. Daraus lernt die KI, was sie verfolgen soll.
export function innerPoints(pts, holes, n) {
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const step = Math.max(x1 - x0, y1 - y0) / 40, rings = [pts, ...holes], list = [];
  if (!(step > 0)) return [];
  for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) {
    const p = { x, y };
    if (!pointInside(p, pts) || holes.some(h => pointInside(p, h))) continue;
    let d = Infinity;
    for (const r of rings) for (let i = 0; i < r.length; i++) d = Math.min(d, segmentDistance(p, r[i], r[(i + 1) % r.length]));
    list.push({ p, d });
  }
  if (!list.length) return [];
  const top = list.reduce((a, b) => b.d > a.d ? b : a), ok = list.filter(c => c.d >= Math.min(top.d * 0.4, step * 2)), out = [top.p];
  while (out.length < n && out.length < ok.length) {
    let best = null, s = -1;
    for (const c of ok) { const v = Math.min(...out.map(o => Math.hypot(o.x - c.p.x, o.y - c.p.y))) * Math.min(1, c.d / (top.d * 0.7)); if (v > s) { s = v; best = c.p; } }
    out.push(best);
  }
  return out;
}
