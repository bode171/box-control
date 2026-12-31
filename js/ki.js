// Goalie-Erkennung: lädt die KI-Dateien bei Bedarf, startet den Rechenbereich und verfolgt den Goalie durchs Video.
import { APP_VERSION } from './config.js';
import { maskToShape, innerPoints, bridge } from './mask.js';
import { NetTracker, tightCrop } from './track.js';
export { plan } from './track.js';
import { isValidNet, suggestFive, defaultZones } from './geometry.js';

const CACHE = 'box-control-ki-1';                       // gleicher Name in sw.js; bleibt bei App-Updates erhalten
const MODEL = ['edgetam-0.bin', 'edgetam-1.bin'];
const FILES = { 'vision.mjs': 168e3, 'tracker.js': 329e3, 'tracker.wasm': 18425594, 'edgetam-0.bin': 18400000, 'edgetam-1.bin': 18318439 };
export const SIZE_MB = 55;
let speed = 0; export const frameMs = () => speed;       // zuletzt gemessene Rechenzeit je Bild
const base = new URL('../ki/', import.meta.url).href, NO_GPU = 'box-control-ohne-gpu';
const TOTAL = Object.values(FILES).reduce((a, b) => a + b, 0);

export async function installed() {
  try { const c = await caches.open(CACHE); return (await Promise.all(Object.keys(FILES).map(f => c.match(base + f)))).every(Boolean); } catch { return false; }
}
async function download(onProgress) {
  const cache = 'caches' in self ? await caches.open(CACHE) : null; let done = 0;
  for (const [f, size] of Object.entries(FILES)) {
    if (cache && await cache.match(base + f)) { done += size; continue; }
    const r = await fetch(base + f, { cache: 'no-cache' }).catch(() => null);
    if (!r || !r.ok) throw new Error(r ? `Die KI-Datei „ki/${f}“ fehlt auf der Webseite. Bitte den ganzen Ordner „ki“ hochladen.` : 'Die KI konnte nicht geladen werden. Für das erste Mal brauchst du Internet.');
    const parts = [], rd = r.body.getReader(); let n = 0;
    for (;;) { const { done: end, value } = await rd.read(); if (end) break; parts.push(value); n += value.length; onProgress(Math.min(1, (done + n) / TOTAL)); }
    if (MODEL.includes(f) && n !== size) throw new Error('Die KI wurde nicht vollständig geladen. Bitte noch einmal versuchen.');
    if (cache) await cache.put(base + f, new Response(new Blob(parts), { headers: { 'content-type': r.headers.get('content-type') || 'application/octet-stream' } }));
    done += size;
  }
}

let worker = null, starting = null, calls = new Map(), nextId = 1;
export let device = null;
function stop(reason) { if (worker) worker.terminate(); worker = null; starting = null; device = null; for (const c of calls.values()) c.no(new Error(reason)); calls.clear(); }
function call(msg, transfer = [], ms = 0) {
  return new Promise((ok, no) => {
    const id = nextId++, t = ms && setTimeout(() => { calls.delete(id); no(new Error('zeit')); }, ms);
    const end = f => v => { clearTimeout(t); f(v); };
    calls.set(id, { ok: end(ok), no: end(no) }); worker.postMessage({ ...msg, id }, transfer);
  });
}
function launch(gpu) {
  worker = new Worker(new URL('./ki-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'device') { device = data.delegate; return; }
    const c = calls.get(data.id); if (!c) return; calls.delete(data.id);
    if ('error' in data) c.no(new Error(data.error)); else c.ok(data.ok);
  };
  worker.onerror = e => { e.preventDefault?.(); stop('Die KI ist auf diesem Gerät abgestürzt: ' + (e.message || 'unbekannt')); };
  return call({ type: 'init', base, model: MODEL, gpu }, [], 90000);
}
const gpuAllowed = () => { try { return localStorage.getItem(NO_GPU) !== APP_VERSION; } catch { return true; } };
const banGpu = () => { try { localStorage.setItem(NO_GPU, APP_VERSION); } catch { /* ohne Speicher eben jedes Mal neu */ } };

// Startet die KI einmal. onStatus bekommt Text für die Anzeige.
export function start(onStatus = () => {}) {
  return starting ||= (async () => {
    try {
      await download(p => onStatus(`KI wird geladen … ${Math.round(p * 100)} %`));
      onStatus('KI startet …');
      if (gpuAllowed()) try { await launch(true); return; } catch { banGpu(); const s = starting; stop('neu'); starting = s; }
      await launch(false);
    } catch (e) { stop('KI nicht gestartet'); throw e.message === 'zeit' ? new Error('Die KI startet auf diesem Gerät nicht. Das Markieren von Hand geht weiter.') : e; }
  })();
}

// Ausschnitt rund ums Tor: Der Goalie ist im ganzen Bild oft zu klein.
export function cropFor(corners, w, h) {
  if (!isValidNet(corners)) return { x: 0, y: 0, w, h };
  const xs = corners.map(c => c.x), ys = corners.map(c => c.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const side = 2.3 * Math.max(x1 - x0, (y1 - y0) * 1.5), cw = Math.round(Math.min(w, side)), ch = Math.round(Math.min(h, side));
  return { x: Math.round(Math.min(w - cw, Math.max(0, (x0 + x1 - cw) / 2))), y: Math.round(Math.min(h - ch, Math.max(0, (y0 + y1 - ch) / 2))), w: cw, h: ch };
}
const cv = document.createElement('canvas');
// source darf kleiner sein als das Medium (gespeichertes Standbild)
function cut(source, media, c) {
  const k = Math.min(1, 800 / Math.max(c.w, c.h)), f = (source.videoWidth || source.naturalWidth || source.width) / media.w;
  cv.width = Math.round(c.w * k); cv.height = Math.round(c.h * k);
  const x = cv.getContext('2d', { willReadFrequently: true });
  x.drawImage(source, c.x * f, c.y * f, c.w * f, c.h * f, 0, 0, cv.width, cv.height);
  return x.getImageData(0, 0, cv.width, cv.height);
}
function gray(img, c) {
  const n = img.width * img.height, data = new Float32Array(n), d = img.data;
  for (let i = 0; i < n; i++) data[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
  return { data, w: img.width, h: img.height, ox: c.x, oy: c.y, s: img.width / c.w };
}
const norm = (p, c) => ({ x: Math.min(0.999, Math.max(0.001, (p.x - c.x) / c.w)), y: Math.min(0.999, Math.max(0.001, (p.y - c.y) / c.h)) });
const inMask = (r, p) => r.mask && r.mask[Math.min(r.h - 1, Math.floor(p.y * r.h)) * r.w + Math.min(r.w - 1, Math.floor(p.x * r.w))];

async function run(img, select, onStatus) {
  await start(onStatus);
  const send = ms => { const image = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height); return call({ type: 'track', image, select }, [image.data.buffer], ms); };
  if (device !== 'GPU') return send(60000);
  // Grafikkarte nur nutzen, wenn sie antwortet und beim Start sinnvolle Umrisse liefert. Sonst auf den Prozessor wechseln.
  try {
    const r = await send(select ? 25000 : 10000);
    if (!select || (r.mask && r.mask.reduce((a, b) => a + b, 0) < r.mask.length * 0.8 && select.positivePoints.some(p => inMask(r, p)))) return r;
  } catch { /* unten weiter */ }
  if (!select) { banGpu(); stop('grafik'); throw new Error('Die Grafikkarte ist ausgestiegen. Bitte die Analyse noch einmal starten, sie läuft dann auf dem Prozessor.'); }
  stop('grafik'); const p = start.cpuOnly(onStatus); await p;
  const r = await send(60000);
  if (r.mask && select.positivePoints.some(q => inMask(r, q))) banGpu();     // Prozessor kann es, die Grafikkarte nicht
  return r;
}
start.cpuOnly = onStatus => starting = (async () => { onStatus?.('KI startet neu …'); try { await launch(false); } catch (e) { stop('KI nicht gestartet'); throw e; } })();

// Umriss aus Antippen. plus/minus: Punkte in Bildpixeln.
export async function outline(source, media, corners, plus, minus, onStatus) {
  const c = tightCrop(corners, plus, media.w, media.h), inside = p => p.x >= c.x && p.y >= c.y && p.x <= c.x + c.w && p.y <= c.y + c.h;
  const area = plus.every(inside) ? c : { x: 0, y: 0, w: media.w, h: media.h };
  const img = cut(source, media, area);
  const r = await run(img, { positivePoints: plus.map(p => norm(p, area)), negativePoints: minus.map(p => norm(p, area)) }, onStatus);
  return r.mask ? maskToShape(r.mask, r.w, r.h, { x: area.x, y: area.y, k: area.w / r.w }, 2.4) : null;   // gröber, damit man die Punkte gut greifen kann
}

const r1 = v => Math.round(v * 10) / 10, rp = p => ({ x: r1(p.x), y: r1(p.y) });
// Verfolgt Goalie und Tor. show(t) stellt das Videobild ein und liefert { source, t }.
export async function analyse({ media, segments, show, onFrame, onStatus, stopped, onTime = () => {} }) {
  const total = segments.reduce((s, g) => s + g.times.length + 1, 0); let n = 0;
  for (const { key, times } of segments) {
    if (stopped()) return;
    let wide = cropFor(key.corners, media.w, media.h), crop = tightCrop(key.corners, key.goalie.pts, media.w, media.h);
    const holes = key.holes.filter(h => h.closed).map(h => h.pts), first = await show(key.t), img = cut(first.source, media, crop);
    const net = new NetTracker(gray(cut(first.source, media, wide), wide), key.corners, key.goalie.pts);
    const pts = innerPoints(key.goalie.pts, holes, 8).filter(p => p.x > crop.x && p.y > crop.y && p.x < crop.x + crop.w && p.y < crop.y + crop.h);
    let r = await run(img, { positivePoints: pts.map(p => norm(p, crop)) }, onStatus);
    let last = r.mask && maskToShape(r.mask, r.w, r.h, { x: crop.x, y: crop.y, k: crop.w / r.w });
    if (!last) throw new Error('Die KI hat den Goalie im markierten Bild nicht erkannt. Bitte den Umriss prüfen.');
    if (stopped()) return;
    let area = last.area, lost = 0, prev = first.t ?? key.t; n++;
    for (const want of times) {
      if (stopped()) return;
      const began = performance.now(), { source, t } = await show(want);
      const pos = net.step(gray(cut(source, media, wide), wide), last.pts);
      crop = tightCrop(pos.corners, last.pts, media.w, media.h, crop.side);
      const im = cut(source, media, crop);
      r = await run(im, null, onStatus); if (stopped()) return;
      const m = r.mask && bridge(r.mask, r.w, r.h), s = m && maskToShape(m.mask, r.w, r.h, { x: crop.x, y: crop.y, k: crop.w / r.w }), good = s && s.area > area * 0.2;
      lost = good ? 0 : lost + 1;
      const low = !good || !pos.ok || r.iou < 0.9 || s.parts > 1 || m.filled > 0.2 || Math.abs(s.area / area - 1) > 0.25 * Math.sqrt(Math.max(1, Math.min(3, Math.abs(t - prev) / 0.1)));   // größerer Abstand, mehr Bewegung erlaubt
      prev = t;
      if (good) { area += (s.area - area) * 0.5; last = s; }
      n++;
      if (lost < 4) {                                   // länger verloren: lieber keine Werte als falsche
        const f = { t, corners: pos.corners.map(rp), goalie: last.pts.map(rp), holes: last.holes.map(h => h.map(rp)), low };
        f.five = suggestFive({ corners: f.corners, goalie: { closed: true, pts: f.goalie }, holes: f.holes.map(p => ({ closed: true, pts: p })), zones: { ...defaultZones(), midY: key.zones.midY } });
        onFrame(f, n / total, performance.now() - began);
      }
      onTime(t); speed = speed ? speed * 0.8 + (performance.now() - began) * 0.2 : performance.now() - began;
      const next = cropFor(pos.corners, media.w, media.h);  // Größe bleibt, nur die Lage wandert mit
      wide = { ...wide, x: Math.min(media.w - wide.w, Math.max(0, next.x + Math.round((next.w - wide.w) / 2))), y: Math.min(media.h - wide.h, Math.max(0, next.y + Math.round((next.h - wide.h) / 2))) };
    }
  }
}
