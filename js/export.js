// Rechnet eine Szene Bild für Bild mit Overlay in ein MP4-Video um. Alles passiert auf dem Gerät.
import { writeMp4 } from './mp4.js';

export const supported = () => typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

// Welche Bilder kommen ins Video? Bei Zeitlupe wird jedes Bild mehrfach gezeigt, bei schnellem Tempo werden Bilder ausgelassen.
// from/to: Sekunden im Original, speed: 0.1 bis 4. Liefert { times, repeat, fps, total }.
export function framePlan(from, to, fps, speed) {
  const skip = Math.max(1, Math.ceil(fps * speed / 60 - 1e-6)), rate = fps * speed / skip, repeat = Math.max(1, Math.ceil(24 / rate - 1e-6));
  const first = Math.round(from * fps), n = Math.max(1, Math.floor((Math.round(to * fps) - first) / skip + 1e-6) + 1);
  return { times: Array.from({ length: n }, (_, i) => (first + i * skip) / fps), repeat, fps: rate * repeat, total: n / rate };
}
// Größe des Videos: höchstens Full HD, gerade Zahlen.
export function outputSize(w, h, max = 1920) {
  const k = Math.min(1, max / Math.max(w, h), Math.sqrt(1920 * 1088 / (w * h))), even = v => Math.max(16, Math.floor(v * k / 2 + 1e-6) * 2);
  return { w: even(w), h: even(h) };
}

async function chooseConfig(w, h, fps, bitrate) {
  for (const codec of ['avc1.64002a', 'avc1.4d402a', 'avc1.42e02a', 'avc1.640028', 'avc1.42e028'])
    for (const extra of [{ hardwareAcceleration: 'no-preference' }, { hardwareAcceleration: 'prefer-software' }]) {
      const c = { codec, width: w, height: h, framerate: Math.round(fps), bitrate, avc: { format: 'avc' }, ...extra };
      try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch { /* nächste Möglichkeit */ }
    }
  return null;
}

// draw(ctx, t): stellt das Bild zur Zeit t ein und zeichnet es samt Overlay. Liefert einen Blob oder null, wenn gestoppt wurde.
export async function renderMp4({ w, h, plan, draw, onProgress = () => {}, stopped = () => false }) {
  const rate = plan.fps / plan.repeat, bitrate = Math.round(Math.min(14e6, Math.max(2.5e6, w * h * rate * 0.14)));
  const config = await chooseConfig(w, h, plan.fps, bitrate);
  if (!config) throw new Error('Dieser Browser kann keine MP4-Videos erstellen. Bitte das Gerät oder den Browser aktualisieren, am PC Edge benutzen.');
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { alpha: false }), samples = []; let avcC = null, error = null, n = 0;
  const enc = new VideoEncoder({
    output: (chunk, meta) => {
      const d = meta && meta.decoderConfig && meta.decoderConfig.description;
      if (d && !avcC) avcC = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
      const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
      samples.push({ data, key: chunk.type === 'key', time: chunk.timestamp / 1e6 });
    },
    error: e => { error = e; },
  });
  try {
    enc.configure(config);
    for (const [i, t] of plan.times.entries()) {
      if (stopped()) return null;
      await draw(ctx, t);
      for (let k = 0; k < plan.repeat; k++, n++) {
        const f = new VideoFrame(c, { timestamp: Math.round(n / plan.fps * 1e6), duration: Math.round(1e6 / plan.fps) });
        enc.encode(f, { keyFrame: n % Math.round(plan.fps * 2) === 0 }); f.close();
        while (enc.encodeQueueSize > 6 && !error && enc.state === 'configured') await new Promise(ok => setTimeout(ok, 4));
        if (error) throw error;
      }
      onProgress((i + 1) / plan.times.length);
    }
    await enc.flush(); if (error) throw error;
    if (stopped()) return null;
    return new Blob(writeMp4({ samples, avcC, width: w, height: h, total: plan.total }), { type: 'video/mp4' });
  } catch (e) { throw new Error('Das Video konnte nicht erstellt werden. ' + (e.message || e)); } finally { if (enc.state !== 'closed') enc.close(); c.width = 0; }
}
