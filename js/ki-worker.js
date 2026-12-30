// Läuft neben der Oberfläche, damit sie bedienbar bleibt. Rechnet mit MediaPipe MaskTracker und dem Modell EdgeTAM.
// Sperre: Aus diesem Bereich sind nur Zugriffe auf die eigene Webadresse möglich.
const own = u => { const x = new URL(typeof u === 'object' && 'url' in u ? u.url : u, self.location.href); return x.origin === self.location.origin || x.protocol === 'blob:' || x.protocol === 'data:'; };
const realFetch = self.fetch.bind(self);
self.fetch = (u, o) => own(u) ? realFetch(u, o) : Promise.reject(new TypeError('Verbindung nach außen ist gesperrt'));
const realOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (m, u, ...r) { if (!own(u)) throw new TypeError('Verbindung nach außen ist gesperrt'); return realOpen.call(this, m, u, ...r); };

let tracker = null, stamp = 0;

async function gpuUsable() {
  try {
    const a = self.navigator.gpu && await self.navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!a) return false;
    const i = a.info || {};
    // Intel-Grafik der 9. Generation blieb im Test beim ersten Bild hängen.
    return !(i.isFallbackAdapter || a.isFallbackAdapter || (i.vendor === 'intel' && /^gen-?(7|8|9)/.test(i.architecture || '')));
  } catch { return false; }
}
async function init({ base, model, gpu }) {
  const delegate = gpu && await gpuUsable() ? 'GPU' : 'CPU';
  self.postMessage({ type: 'device', delegate });
  const { MaskTracker } = await import(base + 'vision.mjs');
  const parts = await Promise.all(model.map(async f => { const r = await fetch(base + f); if (!r.ok) throw new Error('KI-Datei fehlt: ' + f); return new Uint8Array(await r.arrayBuffer()); }));
  const all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  tracker = await MaskTracker.createFromOptions({ wasmLoaderPath: base + 'tracker.js', wasmBinaryPath: base + 'tracker.wasm' }, { baseOptions: { modelAssetBuffer: all, delegate } });
  return { delegate };
}
async function track({ image, select }) {
  if (select) { tracker.reset(); tracker.addObject(1, select); }
  stamp += 33;
  const r = await tracker.trackForVideo(image, stamp), o = r.objects[0];
  if (!o || !o.mask) return { mask: null, w: 0, h: 0, iou: 0 };
  const d = o.mask.data, mask = new Uint8Array(d.length / 4);
  for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4] > 127 ? 1 : 0;
  return { mask, w: o.mask.width, h: o.mask.height, iou: o.iouPrediction };
}
self.onmessage = async ({ data }) => {
  try {
    const r = await (data.type === 'init' ? init(data) : track(data));
    self.postMessage({ id: data.id, ok: r }, r.mask ? [r.mask.buffer] : []);
  } catch (e) { self.postMessage({ id: data.id, error: String(e && e.message || e) }); }
};
