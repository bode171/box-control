// Laden von Fotos und Videos, Bildrate messen, Einzelbilder ansteuern.
export class MediaError extends Error {}
const MAX_PHOTO = 4096, MAX_STILL = 1920;

export const canvasToBlob = (c, type = 'image/jpeg', q = 0.9) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Bild konnte nicht erzeugt werden.')), type, q));

export function loadImage(blob) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => { ok(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    img.onerror = () => { URL.revokeObjectURL(url); no(new MediaError('foto')); };
    img.src = url;
  });
}

function shrink(source, w, h, max) {
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c;
}

export async function preparePhoto(file) {
  const img = await loadImage(file);
  const c = shrink(img, img.naturalWidth, img.naturalHeight, MAX_PHOTO);
  return { blob: await canvasToBlob(c, 'image/jpeg', 0.92), w: c.width, h: c.height };
}

export const grabStill = async (source, w, h) => canvasToBlob(shrink(source, w, h, MAX_STILL));

const once = (el, ok, ms) => new Promise((res, rej) => {
  const end = (f, v) => { clearTimeout(t); el.removeEventListener(ok, good); el.removeEventListener('error', bad); f(v); };
  const good = () => end(res), bad = () => end(rej, new MediaError('video')), t = setTimeout(bad, ms);
  el.addEventListener(ok, good); el.addEventListener('error', bad);
});

// Liest nur Dateianfang und Inhaltsverzeichnis (moov), um den wirklichen Grund zu nennen, wenn ein Video nicht läuft.
// Ergebnis: 'leer' | 'gesperrt' | 'begleitdatei' | 'hevc' | 'prores' | 'andere'
export async function inspectVideo(file) {
  if (!file.size) return 'leer';
  try {
    const read = async (a, n) => new DataView(await file.slice(a, a + n).arrayBuffer());
    const tag = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
    const head = await read(0, 16);
    if (head.byteLength >= 4 && [0x00051607, 0x00051600].includes(head.getUint32(0))) return 'begleitdatei';
    for (let pos = 0, i = 0; pos + 8 <= file.size && i < 1000; i++) {
      const d = await read(pos, 16);
      let size = d.getUint32(0);
      if (size === 1 && d.byteLength >= 16) size = Number(d.getBigUint64(8)); else if (size === 0) size = file.size - pos;
      if (tag(d, 4) === 'moov') {
        const text = new TextDecoder('latin1').decode(await file.slice(pos, pos + Math.min(size, 3e7)).arrayBuffer());
        const codecs = [...text.matchAll(/stsd[^]{12}([a-z0-9]{4})/g)].map(m => m[1]);
        if (codecs.some(c => /^(hvc1|hev1|dvh1|dvhe)$/.test(c))) return 'hevc';
        if (codecs.some(c => /^ap(ch|cn|cs|co|4h|4x)$/.test(c))) return 'prores';
        return 'andere';
      }
      if (size < 8) break;
      pos += size;
    }
  } catch { return 'gesperrt'; }
  return 'andere';
}

export async function openVideo(video, file) {
  if (video.src) URL.revokeObjectURL(video.src);
  const ready = once(video, 'loadedmetadata', 20000);
  video.src = URL.createObjectURL(file);
  video.load();
  await ready;
  // Ohne passenden Decoder laden manche Browser nur den Ton: Breite 0.
  if (!video.videoWidth || !isFinite(video.duration)) {
    if (!video.videoWidth) throw new MediaError('video');
    const settled = once(video, 'durationchange', 5000); video.currentTime = 1e7; await settled; video.currentTime = 0;
  }
  const fps = await probe(video);
  if (video.error) throw new MediaError('video');
  return { w: video.videoWidth, h: video.videoHeight, duration: video.duration, fps };
}

// Zweites, unsichtbares Bild desselben Videos: Damit rechnet die KI voraus, während das sichtbare läuft.
export async function openTwin(twin, src) {
  if (twin.src === src && twin.videoWidth) return;
  const ready = once(twin, 'loadeddata', 20000);
  twin.muted = true; twin.src = src; twin.load();
  try { await ready; } catch { twin.removeAttribute('src'); throw new Error('Live-Anzeige geht mit diesem Video hier nicht. Nimm stattdessen „Video analysieren“.'); }
  try { await twin.play(); } catch { /* nur zum Aufwecken in Safari */ }
  twin.pause();
}
export const closeTwin = twin => { twin.removeAttribute('src'); twin.load(); };

// Spielt stumm ein paar Bilder ab: misst die Bildrate und weckt den Decoder in Safari auf.
async function probe(video) {
  const times = [];
  video.muted = true;
  try {
    video.playbackRate = 0.25;
    await video.play();
    if (video.requestVideoFrameCallback) await new Promise(ok => {
      const t = setTimeout(ok, 2500);
      const cb = (_, m) => { times.push(m.mediaTime); if (times.length < 14) video.requestVideoFrameCallback(cb); else { clearTimeout(t); ok(); } };
      video.requestVideoFrameCallback(cb);
    });
  } catch { /* Autoplay gesperrt: Standardwert, Nutzer kann die Bildrate wählen */ }
  video.pause(); video.playbackRate = 1;
  await seek(video, 0);
  return guessFps(times);
}

export const FPS = [24, 25, 30, 50, 60, 120, 240];
export function guessFps(times) {
  const d = times.slice(1).map((t, i) => t - times[i]).filter(v => v > 0.002).sort((a, b) => a - b);
  if (d.length < 4) return 30;
  const f = 1 / d[Math.floor(d.length / 3)];
  return FPS.reduce((a, b) => Math.abs(Math.log(b / f)) < Math.abs(Math.log(a / f)) ? b : a);
}

// Springt zu t und liefert die echte Startzeit des gezeigten Bildes (null, wenn der Browser sie nicht meldet).
export function seek(video, t, fps = 30) {
  t = Math.min(Math.max(0, t), Math.max(0, video.duration - 0.001));
  return new Promise(ok => {
    let time = null, seeked = false, id = 0, timer = 0;
    const live = !!video.requestVideoFrameCallback;
    const end = () => { clearTimeout(limit); clearTimeout(timer); video.removeEventListener('seeked', on); if (id) video.cancelVideoFrameCallback(id); ok(time); };
    const on = () => { seeked = true; if (!live) end(); else timer = setTimeout(end, time === null ? 150 : 40); };
    const limit = setTimeout(end, 3000);
    // Edge meldet bei HEVC teils die Zeit eines früheren Bildes, obwohl das richtige zu sehen ist.
    // Deshalb zählt nur eine Zeit, die höchstens ein Bild vor dem Ziel liegt.
    const cb = (_, m) => {
      const fits = m.mediaTime <= t + 0.001 && m.mediaTime > t - 1.1 / fps;
      if (fits) time = m.mediaTime;
      id = 0;
      if (fits && seeked) end(); else id = video.requestVideoFrameCallback(cb);
    };
    video.addEventListener('seeked', on);
    if (live) id = video.requestVideoFrameCallback(cb);
    video.currentTime = t;
  });
}
