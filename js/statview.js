// Zeichnet die Statistik: Verlauf für den Bildschirm und die ganze Statistik als Bild zum Verschicken.
import { ZONES } from './geometry.js';
import { ZONE_NAMES, pct } from './render.js';

const INK = '#ffffff', MUTE = '#ccd3d9', GRID = '#ffffff26', LINE = '#3dff8f', DEEP = '#14171a', BAR = '#ff8089';
const font = (px, w = 600) => `${w} ${px}px system-ui, -apple-system, "Segoe UI", sans-serif`;
const sec = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0').replace('.', ',')}`;
export const zoneRows = s => { const top = Math.max(...ZONES.map(z => s.zones[z]), 0.1); return ZONES.map(z => ({ zone: z, name: ZONE_NAMES[z], value: s.zones[z], share: s.zones[z] / top })); };
export const oftenText = s => s.most[s.often] ? `Am häufigsten die größte Lücke: ${ZONE_NAMES[s.often]} (${Math.round(s.most[s.often])} % der Zeit).` : 'In dieser Szene war fast nichts offen.';
export const noteText = s => [s.unsure >= 1 && `${Math.round(s.unsure)} % der Bilder sind unsicher (gestrichelt)`, s.missing >= 1 && `${Math.round(s.missing)} % sind ohne Werte`].filter(Boolean).join(', ');

// Lage des Verlaufs in einem Rechteck; k: Größenfaktor
const area = (r, k) => ({ x: r.x + 44 * k, y: r.y + 10 * k, w: r.w - 58 * k, h: r.h - 34 * k });
export const timeAt = (s, r, px, k = 1) => { const a = area(r, k); return s.from + Math.min(1, Math.max(0, (px - a.x) / a.w)) * (s.to - s.from); };
export const pointAt = (s, t) => s.points.reduce((m, q) => Math.abs(q.t - t) < Math.abs(m.t - t) ? q : m);

export function drawCurve(ctx, s, r, { k = 1, at = null } = {}) {
  const a = area(r, k), X = t => a.x + (t - s.from) / Math.max(1e-6, s.to - s.from) * a.w, Y = v => a.y + (1 - v / 100) * a.h;
  ctx.save(); ctx.lineJoin = ctx.lineCap = 'round'; ctx.font = font(12 * k, 500); ctx.textBaseline = 'middle';
  for (const v of [0, 50, 100]) {
    ctx.strokeStyle = GRID; ctx.lineWidth = k; ctx.beginPath(); ctx.moveTo(a.x, Y(v)); ctx.lineTo(a.x + a.w, Y(v)); ctx.stroke();
    ctx.fillStyle = MUTE; ctx.textAlign = 'right'; ctx.fillText(v + ' %', a.x - 6 * k, Y(v));
  }
  ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.fillText(sec(s.from), a.x, a.y + a.h + 8 * k); ctx.textAlign = 'right'; ctx.fillText(sec(s.to), a.x + a.w, a.y + a.h + 8 * k);
  ctx.strokeStyle = LINE; ctx.lineWidth = 2 * k;
  for (let i = 1; i < s.points.length; i++) {
    const p = s.points[i - 1], q = s.points[i]; if (p.covered === null || q.covered === null) continue;
    ctx.setLineDash(p.low || q.low ? [3 * k, 4 * k] : []); ctx.beginPath(); ctx.moveTo(X(p.t), Y(p.covered)); ctx.lineTo(X(q.t), Y(q.covered)); ctx.stroke();
  }
  ctx.setLineDash([]);
  const dot = (q, col, rad) => { ctx.beginPath(); ctx.arc(X(q.t), Y(q.covered), rad * k, 0, 7); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 2 * k; ctx.strokeStyle = DEEP; ctx.stroke(); };
  const label = (q, text, up) => {                      // Beschriftung bleibt im Bild und liegt neben der Linie
    ctx.font = font(13 * k, 700); const w = ctx.measureText(text).width / 2, y = Y(q.covered) + (up ? -14 : 14) * k;
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, Math.min(a.x + a.w - w, Math.max(a.x + w, X(q.t))), y < a.y + 4 * k ? Y(q.covered) + 14 * k : y > a.y + a.h - 6 * k ? Y(q.covered) - 14 * k : y);
  };
  if (at && at.covered !== null) {
    ctx.strokeStyle = MUTE; ctx.lineWidth = k; ctx.beginPath(); ctx.moveTo(X(at.t), a.y); ctx.lineTo(X(at.t), a.y + a.h); ctx.stroke(); dot(at, INK, 5);
  }
  if (s.best !== s.worst) { dot(s.best, LINE, 5); label(s.best, 'Bester', true); dot(s.worst, LINE, 5); label(s.worst, 'Schwächster', false); }
  ctx.restore();
}

// Ganze Statistik als Bild, hochkant für Messenger
export function drawSheet({ stats: s, name, app }) {
  const W = 1080, H = 1350, c = document.createElement('canvas'), x = c.getContext('2d'); c.width = W; c.height = H;
  const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#383d43'); bg.addColorStop(1, '#25292d'); x.fillStyle = bg; x.fillRect(0, 0, W, H);
  const well = (l, t, w, h) => { x.fillStyle = DEEP; x.beginPath(); x.roundRect(l, t, w, h, 16); x.fill(); };
  const write = (text, l, t, px, col = INK, weight = 700, align = 'left', max = W - 120) => {
    x.font = font(px, weight); x.fillStyle = col; x.textAlign = align; x.textBaseline = 'alphabetic';
    if (x.measureText(text).width > max) { while (text.length > 1 && x.measureText(text + '…').width > max) text = text.slice(0, -1); text += '…'; }
    x.fillText(text, l, t);
  };
  write(name, 60, 105, 56, INK, 800); write(`Szene ${sec(s.from)} bis ${sec(s.to)}`, 60, 155, 32, MUTE, 500);
  [['Ø Abgedeckt', s.covered, ''], ['Bester Moment', s.best.covered, 'bei ' + sec(s.best.t)], ['Schwächster', s.worst.covered, 'bei ' + sec(s.worst.t)]].forEach(([l, v, t], i) => {
    const X = 60 + i * 326; well(X, 195, 308, 190); write(l, X + 24, 245, 30, MUTE, 500); write(pct(v), X + 24, 315, 62, INK, 800, 'left', 270); write(t || `offen ${pct(s.open)}`, X + 24, 358, 26, MUTE, 500);
  });
  write('Abgedeckt im Verlauf', 60, 445, 32); well(60, 465, 960, 360); drawCurve(x, s, { x: 70, y: 480, w: 940, h: 340 }, { k: 2 });
  write('Offen je Zone im Durchschnitt', 60, 885, 32); well(60, 905, 960, 300);
  zoneRows(s).forEach((r, i) => { const Y = 953 + i * 54; write(r.name, 86, Y + 10, 28, INK, 500); x.fillStyle = BAR; x.beginPath(); x.roundRect(320, Y - 12, Math.max(4, 520 * r.share), 24, [0, 8, 8, 0]); x.fill(); write(pct(r.value), 994, Y + 10, 30, INK, 700, 'right'); });
  write(oftenText(s), 60, 1250, 28, INK, 500, 'left', 960);
  write([noteText(s), 'Schätzung aus Kamerasicht'].filter(Boolean).join(' · '), 60, 1290, 23, MUTE, 500, 'left', 960); write(app, 60, 1324, 23, MUTE, 500);
  return c;
}
