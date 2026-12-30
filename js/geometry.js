// Rechenkern: reine Funktionen ohne DOM, damit sie sich mit Node testen lassen.
// Bildkoordinaten sind Pixel (y nach unten). Torkoordinaten sind Meter, Ursprung oben links.
export const NET_W = 1.83;
export const NET_H = 1.22;
export const ZONES = ['ul', 'ur', 'll', 'five', 'lr'];

export function defaultZones() {
  // midX/midY: Trennlinien als Anteil von Torbreite/-höhe.
  // five: linke/rechte Grenze des 5-Hole, je oben (an midY) und unten (am Eis).
  return { midX: 0.5, midY: 0.5, five: { lt: 0.45, lb: 0.4, rt: 0.55, rb: 0.6 }, auto: true };
}

// ---------- Perspektive ----------
export function homography(src, dst) {
  const m = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    m.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-12) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k < 9; k++) m[r][k] -= f * m[c][k];
    }
  }
  return [...m.map((row, i) => row[8] / row[i]), 1];
}

export function project(h, p) {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

const NET_RECT = [{ x: 0, y: 0 }, { x: NET_W, y: 0 }, { x: NET_W, y: NET_H }, { x: 0, y: NET_H }];

export function isValidNet(c) {
  if (!c || c.length !== 4) return false;
  // Alle Ecken müssen im Uhrzeigersinn abbiegen, sonst ist das Viereck verdreht oder eingeknickt.
  return c.every((a, i) => {
    const b = c[(i + 1) % 4], d = c[(i + 2) % 4];
    return (b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x) > 1;
  });
}

export function netTransforms(corners) {
  if (!isValidNet(corners)) return null;
  const toNet = homography(corners, NET_RECT), toImage = homography(NET_RECT, corners);
  return toNet && toImage ? { toNet, toImage } : null;
}

// Sortiert vier beliebig angetippte Ecken: oben links beginnend, im Uhrzeigersinn.
export function orderCorners(pts) {
  const c = centroid(pts);
  const s = [...pts].sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x));
  let k = 0;
  s.forEach((p, i) => { if (p.x + p.y < s[k].x + s[k].y) k = i; });
  return [...s.slice(k), ...s.slice(0, k)];
}

// ---------- Intervalle auf einer Zeile ----------
export function union(a, b) {
  const all = [...a, ...b].sort((p, q) => p[0] - q[0]), out = [];
  for (const [s, e] of all) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

export function subtract(a, b) {
  let out = a.map(i => [...i]);
  for (const [s, e] of b) {
    out = out.flatMap(([p, q]) => (e <= p || s >= q) ? [[p, q]] : [[p, Math.min(q, s)], [Math.max(p, e), q]].filter(i => i[1] > i[0]));
  }
  return out;
}

// Schnitt eines Umrisses mit der Strecke p0->p1 als Abschnitte t in [0,1] (Füllregel "nonzero").
function lineIntervals(pts, p0, p1) {
  const dx = p1.x - p0.x, dy = p1.y - p0.y, len2 = dx * dx + dy * dy, hits = [];
  const side = p => dx * (p.y - p0.y) - dy * (p.x - p0.x);
  let a = pts[pts.length - 1], sa = side(a);
  for (const b of pts) {
    const sb = side(b);
    if ((sa < 0) !== (sb < 0)) {
      const k = sa / (sa - sb), x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k;
      const t = ((x - p0.x) * dx + (y - p0.y) * dy) / len2;
      hits.push([Math.min(1, Math.max(0, t)), sa < 0 ? 1 : -1]);
    }
    a = b; sa = sb;
  }
  hits.sort((p, q) => p[0] - q[0]);
  const out = [];
  let w = 0, start = 0;
  for (const [t, d] of hits) {
    if (w === 0) start = t;
    w += d;
    if (w === 0 && t > start) out.push([start, t]);
  }
  return union(out, []);
}

const usable = s => s && s.closed && s.pts.length >= 3;

// Tastet das Tor zeilenweise ab. In x ist jede Zeile exakt, in y wird fein abgetastet.
// Gerechnet wird entlang der Zeile im Bild, damit Teile weit außerhalb des Tors nicht stören.
function scan(marks, rows, withBlade) {
  const tf = netTransforms(marks.corners);
  if (!tf || !usable(marks.goalie)) return null;
  const holes = (marks.holes || []).filter(usable), list = [];
  for (let i = 0; i < rows; i++) {
    const y = (i + 0.5) / rows * NET_H;
    const p0 = project(tf.toImage, { x: 0, y }), p1 = project(tf.toImage, { x: NET_W, y });
    let cov = lineIntervals(marks.goalie.pts, p0, p1);
    for (const h of holes) cov = subtract(cov, lineIntervals(h.pts, p0, p1));
    if (withBlade && usable(marks.blade)) cov = union(cov, lineIntervals(marks.blade.pts, p0, p1));
    const toX = t => project(tf.toNet, { x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t }).x;
    cov = cov.map(([s, e]) => [s <= 0 ? 0 : toX(s), e >= 1 ? NET_W : toX(e)]);
    list.push({ y, covered: cov, open: subtract([[0, NET_W]], cov) });
  }
  return { list, tf };
}

// Grenzen des 5-Hole in Metern auf Höhe y (untere Torhälfte).
export function fiveBounds(z, y) {
  const top = z.midY * NET_H, k = top >= NET_H ? 1 : (y - top) / (NET_H - top), f = z.five;
  return [(f.lt + (f.lb - f.lt) * k) * NET_W, (f.rt + (f.rb - f.rt) * k) * NET_W];
}

export function measure(marks, { rows = 600, withBlade = true } = {}) {
  const sc = scan(marks, rows, withBlade);
  if (!sc) return null;
  const z = marks.zones || defaultZones(), dy = NET_H / rows, total = NET_W * NET_H;
  const acc = {};
  for (const k of ZONES) acc[k] = { a: 0, cy: 0, cx: 0, parts: [] };
  for (const { y, open } of sc.list) {
    let bands;
    if (y < z.midY * NET_H) bands = [['ul', 0, z.midX * NET_W], ['ur', z.midX * NET_W, NET_W]];
    else {
      const [l, r] = fiveBounds(z, y);
      bands = [['ll', 0, l], ['five', l, r], ['lr', r, NET_W]];
    }
    for (const [s, e] of open) for (const [k, b0, b1] of bands) {
      const p = Math.max(s, b0), q = Math.min(e, b1);
      if (q <= p) continue;
      const a = (q - p) * dy, o = acc[k];
      o.a += a; o.cy += a * y; o.cx += a * (p + q) / 2; o.parts.push([p, q, y]);
    }
  }
  const zones = {}, labels = {};
  let open = 0;
  for (const k of ZONES) {
    const o = acc[k];
    zones[k] = o.a / total * 100;
    open += zones[k];
    if (!o.a) continue;
    // Beschriftung: breite offene Stelle nahe am Schwerpunkt, damit sie nicht auf dem Goalie sitzt.
    const cy = o.cy / o.a, cx = o.cx / o.a;
    let best = null, score = -Infinity;
    for (const [p, q, y] of o.parts) {
      const x = Math.min(q - (q - p) * 0.3, Math.max(p + (q - p) * 0.3, cx));
      const s = Math.min(q - p, 0.5) - 1.5 * Math.abs(y - cy) - 0.5 * Math.abs(x - cx);
      if (s > score) { score = s; best = { x, y }; }
    }
    labels[k] = project(sc.tf.toImage, best);
  }
  return { covered: 100 - open, open, zones, labels };
}

// Rundet auf eine Nachkommastelle, sodass Zonen = offen und offen + abgedeckt = 100 exakt aufgehen.
export function roundResult(res) {
  const items = [['covered', res.covered], ...ZONES.map(k => [k, res.zones[k]])]
    .map(([k, v]) => ({ k, n: Math.floor(v * 10 + 1e-7), rest: v * 10 - Math.floor(v * 10 + 1e-7) }));
  let missing = 1000 - items.reduce((s, i) => s + i.n, 0);
  for (const i of [...items].sort((a, b) => b.rest - a.rest)) if (missing-- > 0) i.n++;
  const get = k => items.find(i => i.k === k).n / 10;
  const zones = Object.fromEntries(ZONES.map(k => [k, get(k)]));
  return { covered: get('covered'), open: (1000 - items[0].n) / 10, zones };
}

// Schlägt die 5-Hole-Grenzen vor: Lücke zwischen den Schonern suchen, Linien in die Schoner legen.
export function suggestFive(marks) {
  const z = marks.zones || defaultZones();
  const sc = scan(marks, 200, false);
  if (!sc) return defaultZones().five;
  const low = sc.list.filter(r => r.y >= z.midY * NET_H);
  let mass = 0, mx = 0;
  for (const r of low) for (const [s, e] of r.covered) { mass += e - s; mx += (e - s) * (s + e) / 2; }
  const cx = mass ? mx / mass : NET_W / 2;
  let groups = [];
  const done = [];
  for (const r of low) {
    const next = [];
    for (let i = 0; i + 1 < r.covered.length; i++) {
      const left = r.covered[i], right = r.covered[i + 1];
      const row = { y: r.y, gl: left[1], gr: right[0], l: Math.max((left[0] + left[1]) / 2, left[1] - 0.12), r: Math.min((right[0] + right[1]) / 2, right[0] + 0.12) };
      const g = groups.find(g => { const p = g[g.length - 1]; return p.gl < row.gr && row.gl < p.gr; });
      if (g && !next.includes(g)) { g.push(row); next.push(g); } else next.push([row]);
    }
    done.push(...groups.filter(g => !next.includes(g)));
    groups = next;
  }
  done.push(...groups);
  let best = null, score = 0;
  for (const g of done) {
    if (g.length < 6 || g[g.length - 1].y < NET_H * 0.8) continue;
    let a = 0, gx = 0;
    for (const r of g) { a += r.gr - r.gl; gx += (r.gr - r.gl) * (r.gl + r.gr) / 2; }
    const s = a * Math.exp(-(((gx / a - cx) / 0.3) ** 2));
    if (s > score) { score = s; best = g; }
  }
  const unit = v => Math.min(1, Math.max(0, v / NET_W));
  if (!best) return { lt: unit(cx - 0.08), lb: unit(cx - 0.16), rt: unit(cx + 0.08), rb: unit(cx + 0.16) };
  const top = z.midY * NET_H;
  const fit = (key, edge, dir) => {
    const n = best.length, my = best.reduce((s, r) => s + r.y, 0) / n, mv = best.reduce((s, r) => s + r[key], 0) / n;
    let num = 0, den = 0;
    for (const r of best) { num += (r.y - my) * (r[key] - mv); den += (r.y - my) ** 2; }
    const m = den ? num / den : 0;
    let b = mv - m * my, shift = 0;
    for (const r of best) shift = Math.max(shift, dir * ((m * r.y + b) - r[edge]));
    b -= dir * shift;
    return [m * top + b, m * NET_H + b];
  };
  let [lt, lb] = fit('l', 'gl', 1), [rt, rb] = fit('r', 'gr', -1);
  if (lt > rt) lt = rt = (lt + rt) / 2;
  return { lt: unit(lt), lb: unit(lb), rt: unit(rt), rb: unit(rb) };
}

// ---------- Umrisse ----------
export function centroid(pts) {
  return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
}

export function signedArea(pts) {
  let a = 0;
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; });
  return a / 2;
}

export function segmentDistance(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  const t = l ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

export function pointInside(p, pts) {
  let w = 0;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length], c = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y);
    if (a.y <= p.y) { if (b.y > p.y && c > 0) w++; } else if (b.y <= p.y && c < 0) w--;
  });
  return w !== 0;
}

export function simplify(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length), stack = [[0, pts.length - 1]];
  keep[0] = keep[pts.length - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop();
    let d = eps, k = -1;
    for (let i = a + 1; i < b; i++) { const v = segmentDistance(pts[i], pts[a], pts[b]); if (v > d) { d = v; k = i; } }
    if (k > 0) { keep[k] = 1; stack.push([a, k], [k, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

export function resample(pts, n) {
  const seg = pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return Math.hypot(q.x - p.x, q.y - p.y); });
  const total = seg.reduce((s, v) => s + v, 0), out = [];
  let i = 0, acc = 0;
  for (let k = 0; k < n; k++) {
    const d = total * k / n;
    while (i < pts.length - 1 && acc + seg[i] < d) acc += seg[i++];
    const f = seg[i] ? (d - acc) / seg[i] : 0, a = pts[i], b = pts[(i + 1) % pts.length];
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  return out;
}

const mix = (a, b, t) => a + (b - a) * t;
const mixP = (a, b, t) => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) });

export function morph(a, b, t) {
  // Gleiche Herkunft und Punktzahl: Punkte gehören direkt zusammen.
  if (a.lid && a.lid === b.lid && a.pts.length === b.pts.length) return { closed: true, lid: a.lid, pts: a.pts.map((p, i) => mixP(p, b.pts[i], t)) };
  const n = 160, turn = pts => signedArea(pts) < 0 ? [...pts].reverse() : pts;
  const p = resample(turn(a.pts), n), q = resample(turn(b.pts), n), ca = centroid(p), cb = centroid(q);
  let best = 0, cost = Infinity;
  for (let s = 0; s < n; s++) {
    let c = 0;
    for (let i = 0; i < n && c < cost; i += 2) {
      const r = q[(i + s) % n];
      c += (p[i].x - ca.x - r.x + cb.x) ** 2 + (p[i].y - ca.y - r.y + cb.y) ** 2;
    }
    if (c < cost) { cost = c; best = s; }
  }
  return { closed: true, pts: p.map((v, i) => mixP(v, q[(i + best) % n], t)) };
}

// Form, die nur in einem der beiden Bilder vorkommt: wandert mit dem Goalie und schrumpft.
function fade(s, amount, dx, dy) {
  const c = centroid(s.pts);
  return { closed: true, pts: s.pts.map(p => ({ x: mix(p.x, c.x, amount) + dx, y: mix(p.y, c.y, amount) + dy })) };
}

export function interpolateMarks(a, b, t) {
  const ga = centroid(resample(a.goalie.pts, 64)), gb = centroid(resample(b.goalie.pts, 64));
  const mx = gb.x - ga.x, my = gb.y - ga.y;
  const pair = (p, q) => p && q ? morph(p, q, t) : p ? fade(p, t, mx * t, my * t) : q ? fade(q, 1 - t, -mx * (1 - t), -my * (1 - t)) : null;
  const ha = a.holes.filter(usable), rest = b.holes.filter(usable), holes = [];
  for (const h of ha) {
    const c = centroid(h.pts);
    let k = rest.findIndex(r => r.lid && r.lid === h.lid);
    if (k < 0) {
      let d = 0.35 * Math.sqrt(Math.abs(signedArea(a.goalie.pts)));
      rest.forEach((r, i) => { const o = centroid(r.pts), v = Math.hypot(o.x - c.x - mx, o.y - c.y - my); if (v < d) { d = v; k = i; } });
    }
    holes.push(pair(h, k >= 0 ? rest.splice(k, 1)[0] : null));
  }
  for (const r of rest) holes.push(pair(null, r));
  const za = a.zones, zb = b.zones, five = {};
  for (const k of ['lt', 'lb', 'rt', 'rb']) five[k] = mix(za.five[k], zb.five[k], t);
  return {
    corners: a.corners.map((p, i) => mixP(p, b.corners[i], t)),
    puck: a.puck && b.puck ? mixP(a.puck, b.puck, t) : null,
    goalie: morph(a.goalie, b.goalie, t),
    blade: pair(usable(a.blade) ? a.blade : null, usable(b.blade) ? b.blade : null),
    holes,
    zones: { midX: mix(za.midX, zb.midX, t), midY: mix(za.midY, zb.midY, t), five, auto: false },
  };
}
