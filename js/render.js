// Zeichnet Bild und Overlay. Gleiche Funktion für Bühne, Lupe und PNG-Export.
import { NET_W, NET_H, ZONES, netTransforms, project, fiveBounds } from './geometry.js';
export const COLORS = { orange: '#ff8126', blue: '#1fe0ff', green: '#3dff8f', red: '#ff4d62' };
export const ZONE_NAMES = { ul: 'Oben links', ur: 'Oben rechts', ll: 'Unten links', five: '5-Hole', lr: 'Unten rechts' };
export const pct = v => v.toFixed(1).replace('.', ',') + ' %';
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const layers = [document.createElement('canvas'), document.createElement('canvas')];

function path(ctx, pts, v, close = true) {
  ctx.beginPath();
  pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p.x * v.s + v.x, p.y * v.s + v.y));
  if (close) ctx.closePath();
}

// Griffe der Zonengrenzen in Bildkoordinaten
export function zoneHandles(m) {
  const tf = netTransforms(m.corners);
  if (!tf) return [];
  const z = m.zones, at = (x, y) => project(tf.toImage, { x: x * NET_W, y: y * NET_H });
  return [
    { key: 'midX', ...at(z.midX, z.midY * 0.3) }, { key: 'midY', ...at(0.06, z.midY) },
    { key: 'lt', ...at(z.five.lt, z.midY) }, { key: 'rt', ...at(z.five.rt, z.midY) },
    { key: 'lb', ...at(z.five.lb, 1) }, { key: 'rb', ...at(z.five.rb, 1) },
  ];
}

function fills(ctx, m, v, withBlade) {
  const [A, B] = layers, W = ctx.canvas.width, H = ctx.canvas.height, tr = ctx.getTransform();
  const c = layers.map(l => { l.width = W; l.height = H; const x = l.getContext('2d'); x.setTransform(tr); return x; });
  const poly = (x, pts, op, col) => { x.globalCompositeOperation = op; x.fillStyle = col; path(x, pts, v); x.fill(); };
  const whole = (x, op, draw) => { x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = op; draw(x); x.restore(); };
  poly(c[0], m.goalie.pts, 'source-over', '#fff');
  for (const h of m.holes) if (h.closed) poly(c[0], h.pts, 'destination-out', '#fff');
  if (withBlade && m.blade && m.blade.closed) poly(c[0], m.blade.pts, 'source-over', '#fff');
  poly(c[1], m.corners, 'source-over', COLORS.red);
  whole(c[1], 'destination-out', x => x.drawImage(A, 0, 0));
  whole(c[0], 'source-in', x => { x.fillStyle = COLORS.green; x.fillRect(0, 0, W, H); });
  poly(c[0], m.corners, 'destination-in', '#fff');
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.36;
  ctx.drawImage(A, 0, 0); ctx.drawImage(B, 0, 0); ctx.restore();
}

function pill(ctx, text, x, y, size, color, k, align = 'center') {
  ctx.font = `700 ${size}px ${FONT}`;
  const w = ctx.measureText(text).width + size * 0.8, h = size * 1.5, l = align === 'center' ? x - w / 2 : x;
  ctx.fillStyle = 'rgba(0,0,0,.78)';
  ctx.beginPath(); ctx.roundRect(l, y - h / 2, w, h, 5 * k); ctx.fill();
  ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(text, l + size * 0.4, y + size * 0.05);
  return w;
}

// v: Ansicht {s, x, y}; k: Größenfaktor für Linien und Schrift
export function drawScene(ctx, { source, w, h, marks: m, values, labels, estimated, tag = estimated ? 'geschätzt' : '', v, k = 1, withBlade = true, edit = null, lens = false, bounds }) {
  if (source) ctx.drawImage(source, v.x, v.y, w * v.s, h * v.s);
  if (!m) return;
  const S = p => ({ x: p.x * v.s + v.x, y: p.y * v.s + v.y }), full = m.corners.length === 4;
  const stroke = (pts, col, width, dash = [], close = true) => {
    ctx.setLineDash(dash.map(d => d * k)); ctx.lineJoin = 'round';
    path(ctx, pts, v, close); ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = (width + 2) * k; ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = width * k; ctx.stroke(); ctx.setLineDash([]);
  };
  if (values && !lens) fills(ctx, m, v, withBlade);
  if (full && m.puck) for (const c of m.corners) stroke([m.puck, c], COLORS.blue, 1, [5, 6], false);
  if (m.corners.length) stroke(m.corners, COLORS.orange, 2, [], full);

  const step = edit && edit.step, zonesOn = step === 'zones', tf = full && values && !lens && netTransforms(m.corners);
  if (tf) {
    const z = m.zones, at = (x, y) => project(tf.toImage, { x, y }), my = z.midY * NET_H, mx = z.midX * NET_W;
    const [lt, rt] = fiveBounds(z, my), [lb, rb] = fiveBounds(z, NET_H);
    for (const [a, b] of [[at(0, my), at(NET_W, my)], [at(mx, 0), at(mx, my)], [at(lt, my), at(lb, NET_H)], [at(rt, my), at(rb, NET_H)]])
      stroke([a, b], zonesOn ? COLORS.blue : 'rgba(255,255,255,.75)', zonesOn ? 2 : 1, [6, 5], false);
  }
  const outline = (s, col, dash) => { if (s && s.pts.length) stroke(s.pts, col, 2, dash, s.closed); };
  outline(m.goalie, COLORS.green, estimated ? [8, 5] : []);
  for (const o of m.holes) outline(o, COLORS.red);
  outline(m.blade, COLORS.blue, withBlade ? [] : [4, 5]);
  if (edit && edit.path) stroke(edit.path, '#fff', 2, [], false);

  const dot = (p, r, fill, ring = '#000') => { const q = S(p); ctx.beginPath(); ctx.arc(q.x, q.y, r * k, 0, 7); ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 2 * k; ctx.strokeStyle = ring; ctx.stroke(); };
  if (m.puck) { const q = S(m.puck); ctx.beginPath(); ctx.ellipse(q.x, q.y, 11 * k, 6 * k, 0, 0, 7); ctx.fillStyle = '#000'; ctx.fill(); ctx.lineWidth = 2.5 * k; ctx.strokeStyle = COLORS.blue; ctx.stroke(); }
  if (step === 'net') m.corners.forEach(c => dot(c, 7, COLORS.orange, '#fff'));
  if (edit && edit.shapes) for (const s of edit.shapes) s.pts.forEach((p, i) => {
    const on = edit.sel === p;
    dot(p, on ? 7 : (!s.closed && i === 0 ? 7 : 4), on ? COLORS.orange : '#fff', on ? '#fff' : '#000');
  });
  if (edit && edit.taps) { for (const t of edit.taps.plus) dot(t, 5, COLORS.green, '#000'); for (const t of edit.taps.minus) dot(t, 5, COLORS.red, '#fff'); }
  if (zonesOn && !lens) for (const p of zoneHandles(m)) dot(p, 10, COLORS.blue, '#fff');

  if (values && !lens) {
    for (const z of ZONES) if (values.zones[z] >= 0.1 && labels[z]) { const q = S(labels[z]); pill(ctx, pct(values.zones[z]), q.x, q.y, 14 * k, '#ff9aa1', k); }
    const b = bounds || { x: v.x, y: v.y };
    let x = b.x + 8 * k; const y = b.y + 20 * k;
    x += pill(ctx, 'Abgedeckt ' + pct(values.covered), x, y, 15 * k, COLORS.green, k, 'left') + 5 * k;
    x += pill(ctx, 'Offen ' + pct(values.open), x, y, 15 * k, '#ff9aa1', k, 'left') + 5 * k;
    if (tag) pill(ctx, tag, b.x + 8 * k, y + 27 * k, 14 * k, '#ffb27a', k, 'left');
  }
}
