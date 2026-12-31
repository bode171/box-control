// Oberfläche: verbindet Projekt, Medium, Bühne und Bedienung.
import { APP_NAME, APP_VERSION, FILE_SLUG } from './config.js';
import * as G from './geometry.js';
import * as M from './model.js';
import * as store from './store.js';
import * as media from './media.js';
import * as ki from './ki.js';
import * as Q from './quality.js';
import * as S from './stats.js';
import * as V from './statview.js';
import * as X from './export.js';
import { nextJob, liveStep, liveTimes, liveRate } from './live.js';
import { spread } from './mask.js';
import { drawScene, zoneHandles, ZONE_NAMES, pct } from './render.js';

const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d'), video = $('video'), twin = $('twin'), stage = $('stage');
const st = {
  project: null, frameId: null, mode: 'watch', step: 'net', target: 'goalie', method: 'points', sel: null,
  time: 0, videoReady: false, still: null, view: { s: 1, x: 0, y: 0 }, fitted: true, undo: [], redo: [], path: null, lens: null, speed: 1, follow: false, live: null, slowed: false,
  taps: null, run: null,                              // KI: gesetzte Tipps, laufende Analyse
  review: null, markStart: null,                      // Stellen prüfen { list, i }; Stand vor dem Markieren
};
let kiReady = false; ki.installed().then(v => { kiReady = v; });
const isVideo = () => st.project.media.kind === 'video';
const tol = () => 0.5 / st.project.media.fps;
const frame = () => st.project.frames.find(f => f.id === st.frameId) || null;
const ICON_PLAY = '<svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z"/></svg>', ICON_PAUSE = '<svg viewBox="0 0 24 24"><path d="M7 5h3v14H7zM14 5h3v14h-3z"/></svg>';

// ---------- kleine Helfer ----------
function el(tag, props = {}, ...kids) { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; }
const btn = (label, onclick, cls = '', disabled = false) => el('button', { type: 'button', textContent: label, onclick, className: cls, disabled });
const row = (...b) => el('div', { className: 'row' }, ...b);
let toastTimer;
function toast(text) { const t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200); }
function dialog(title, content, buttons = [['Schließen', null, 'primary']]) {
  const d = $('dlg');
  if (d.open) d.close();
  const bs = buttons.map(([label, fn, cls]) => btn(label, () => { d.close(); if (fn) fn(); }, cls || ''));
  d.replaceChildren(el('h2', { textContent: title }), ...[].concat(content), el('div', { className: 'btns' }, ...bs));
  d.className = ''; d.showModal(); d.scrollTop = 0;
}
const p = text => el('p', { textContent: text });
const items = (tag, list) => el(tag, {}, ...list.map(t => el('li', { textContent: t })));
const say = text => { $('busy').firstElementChild.textContent = text; };
async function busy(fn, text = 'Wird geladen …') { say(text); $('busy').hidden = false; try { return await fn(); } finally { $('busy').hidden = true; } }
const fail = e => dialog('Das hat nicht geklappt', p(e instanceof TypeError ? 'Die Datei ist beschädigt oder passt nicht zu dieser App.' : e.message || String(e)));

async function videoHelp(file) {
  const why = await media.inspectVideo(file), convert = 'Oder wandle das Video in MP4 (H.264) um, zum Beispiel mit dem kostenlosen Programm HandBrake.';
  if (why === 'begleitdatei') return dialog('Das ist nicht das Video', [
    p(`„${file.name}“ ist nur eine kleine Begleitdatei vom Mac.`),
    p(file.name.startsWith('._') ? `Wähle im selben Ordner die Datei ohne „._“ am Anfang: „${file.name.slice(2)}“.` : 'Wähle im selben Ordner die große Datei mit fast gleichem Namen.')],
  [['Andere Datei wählen', () => $(st.project ? 'fVideo' : 'fMedia').click(), 'primary'], ['Schließen', null]]);
  if (why === 'leer' || why === 'gesperrt') return dialog('Das Video lässt sich nicht lesen', p('Die Datei ist leer oder noch nicht ganz auf diesem Gerät. Kopiere sie zuerst vollständig auf den PC, zum Beispiel auf den Schreibtisch, und wähle sie dann noch einmal.'));
  if (why === 'hevc') return dialog('iPhone-Format: Dieser Browser kann es nicht', [
    p('Das Video ist im iPhone-Format HEVC (H.265). Diesem PC oder Browser fehlt das passende Abspielteil.'),
    items('ul', ['Windows: im Microsoft Store „HEVC-Videoerweiterungen“ installieren, dann Edge neu starten und das Video noch einmal laden.', 'Oder das Video auf dem iPhone oder iPad in dieser App öffnen, dort markieren und das Projekt exportieren.', convert, 'Für neue Videos am iPhone: Einstellungen › Kamera › Formate › „Maximale Kompatibilität“.'])]);
  dialog('Dieses Video läuft in diesem Browser nicht', [
    p(why === 'prores' ? 'Das Video ist im Profi-Format ProRes. Browser am PC spielen das nicht ab.' : 'Der Browser kennt das Format nicht oder die Datei ist beschädigt.'),
    items('ul', [why === 'prores' ? 'Für neue Videos am iPhone „Apple ProRes“ in der Kamera ausschalten.' : 'Prüfe, ob das Video in einem anderen Programm läuft.', convert])]);
}
function transferHelp() {
  dialog('Video vom iPhone auf den PC', [
    el('p', { textContent: 'Mit Kabel:' }),
    items('ol', ['iPhone anschließen, entsperren und „Vertrauen“ antippen.', 'Im Windows-Explorer „Apple iPhone“ › „Internal Storage“ öffnen.', 'Video auf den Schreibtisch kopieren. Dann in dieses Fenster ziehen oder über „Foto oder Video laden“ wählen.']),
    el('p', { textContent: 'Ohne Kabel:' }),
    items('ol', ['Am PC icloud.com/photos öffnen und anmelden (iCloud-Fotos muss am iPhone an sein).', 'Video auswählen, herunterladen und hier hineinziehen.']),
    p('Ganz ohne Kopieren: Die App am iPhone öffnen, dort das Video aus der Mediathek laden und markieren. Im Menü „Projekt exportieren“ und die kleine Datei am PC importieren. Die markierten Bilder sind dann dabei, das Video nicht.')]);
}
function help() {
  dialog('So geht’s', [
    items('ol', ['Foto oder Video laden. Beim Video zur passenden Stelle gehen und „Bild markieren“ drücken.', 'Tor: die 4 Ecken antippen, an der Innenkante der Pfosten.', 'Puck antippen.', 'Goalie: „KI“ drücken und grob über Maske, Trikot und beide Schoner malen. Die App zeichnet den Umriss. Oder selbst Punkte setzen oder frei zeichnen, samt Ausrüstung. Lücken als „Loch“ markieren.', 'Fertig: Grün ist abgedeckt, Rot ist offen.']),
    items('ul', ['Szene berechnen: Ein Bild markieren und die Länge der Szene wählen. Die KI verfolgt Goalie und Tor, danach läuft die Szene in jedem Tempo mit Werten. Das ist am genauesten.', '„Stellen prüfen“ zeigt die wichtigsten unsicheren Bilder. Oben steht, bei welcher Stelle du bist, mit den Pfeilen geht es vor und zurück. Stimmt der Umriss: „Passt so“. Sonst „Verbessern“ und „Übernehmen“. Am Ende einmal „Neu berechnen“.', '„Statistik“ zeigt Durchschnitt, besten und schwächsten Moment und die offenen Zonen. „Video speichern“ macht aus der Szene ein MP4 mit allen Werten.', 'Live abspielen: Das Video läuft langsam, die KI rechnet nebenher. Je langsamer das Tempo, desto genauer.', 'KI-Umriss verbessern: Fehlt etwas, dort tippen. Ist zu viel dabei, in die grüne Fläche tippen, die weg soll.', 'Schmale Streifen durch einen Schläger vor dem Goalie schließt die App. Steht ein Spieler breit davor, zeigt das Bild zu viel offen.', 'Ohne KI: Beim Video mehrere Bilder markieren. Dazwischen rechnet die App weiter und schreibt „geschätzt“ dazu.', 'Finger auflegen zeigt die Lupe, erst beim Loslassen wird der Punkt gesetzt. Zwei Finger zoomen und verschieben. Der Knopf ⤢ wechselt zwischen ganzem Bild und Tor.', 'Punkt ziehen = verschieben. Auf die Linie tippen = neuer Punkt. In den Umriss fassen und ziehen = alles verschieben.', 'Am PC: Mausrad zoomt, rechte Maustaste verschiebt, Leertaste spielt ab, Pfeiltasten springen ein Bild, [ und ] ändern das Tempo.']),
    p('Die Werte sind Schätzungen aus Kamerasicht. Am besten steht die Kamera direkt hinter dem Puck, knapp über dem Eis. Links und rechts gelten aus Sicht der Kamera.'),
    p('Alles bleibt auf diesem Gerät. Safari kann Daten löschen, wenn du die Seite länger nicht benutzt: App zum Home-Bildschirm hinzufügen und wichtige Projekte exportieren.'),
    p(`${APP_NAME}, Version ${APP_VERSION}`)]);
}

// ---------- Projekt öffnen, speichern ----------
let saveTimer, saving = Promise.resolve();
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500); }
function saveNow() {
  clearTimeout(saveTimer); saveTimer = null;
  if (!st.project) return saving;
  st.project.updated = Date.now();
  const copy = { ...st.project, frames: M.cloneFrames(st.project.frames) };
  saving = saving.then(() => store.save(copy)).catch(() => toast('Speichern nicht möglich. Bitte Projekt exportieren.'));
  return saving;
}

async function openMedia(file) {
  if (!file) return;
  if (/\.json$/i.test(file.name)) return importFile(file);
  const looksVideo = file.type.startsWith('video/') || /\.(mov|mp4|m4v|webm|mkv|avi)$/i.test(file.name);
  await closeProject();
  const name = file.name.replace(/\.[^.]+$/, '') || 'Projekt';
  try {
    await busy(async () => {
      if (looksVideo) {
        const m = await media.openVideo(video, file);
        await enter(M.newProject(name, { kind: 'video', name: file.name, ...m }), true);
      } else {
        const ph = await media.preparePhoto(file), pr = M.newProject(name, { kind: 'image', name: file.name, w: ph.w, h: ph.h, duration: 0, fps: 30 });
        pr.frames.push(M.newFrame(0, ph.blob));
        await enter(pr, false);
      }
    });
    navigator.storage?.persist?.().catch(() => {});
    saveNow();
  } catch (e) {
    if (e instanceof media.MediaError) {
      if (looksVideo) await videoHelp(file);
      else dialog('Dieses Foto lässt sich nicht öffnen', p('Der Browser kennt das Bildformat nicht. iPhone-Fotos im Format HEIC laufen am PC oft nicht: Bitte als JPG speichern oder das Foto auf dem iPhone öffnen.'));
    } else fail(e);
  }
}

async function enter(project, videoReady) {
  Object.assign(st, { project, videoReady, time: 0, still: null, undo: [], redo: [], sel: null, path: null, taps: null, target: 'goalie', method: kiReady ? 'ki' : 'points', fitted: true, follow: false, slowed: false, speed: 1, review: null, markStart: null });
  $('home').hidden = true; $('editor').hidden = false;
  if (project.media.kind === 'image') {
    st.frameId = project.frames[0].id; st.mode = 'mark';
    st.step = M.isComplete(project.frames[0]) ? 'result' : 'net';
    await loadStill(project.frames[0]);
  } else {
    st.mode = 'watch'; st.frameId = null;
    if (!videoReady && project.frames[0]) await showFrame(project.frames[0]);
  }
  resize(); refresh();
}

async function loadStill(f) { st.still = f && f.image ? await media.loadImage(f.image).catch(() => null) : null; }

async function closeProject() {
  if (!st.project) return;
  await stopRun(); pause(); await liveDone;
  if (st.mode === 'mark' && isVideo()) finish(true);
  await saveNow(); if (twin.src) media.closeTwin(twin);
  if (video.src) { URL.revokeObjectURL(video.src); video.removeAttribute('src'); video.load(); }
  st.project = null; st.still = null; st.videoReady = false;
  $('editor').hidden = true; $('home').hidden = false;
}

async function importFile(file) {
  if (!file) return;
  try {
    const pr = M.importProject(await file.text());
    await closeProject(); await enter(pr, false); saveNow(); toast('Projekt importiert');
  } catch (e) { fail(e); }
}

async function showProjects() {
  let list;
  try { list = await store.list(); } catch { return dialog('Meine Projekte', p('Der Browser erlaubt hier keinen Speicher (z. B. im privaten Modus).')); }
  const rows = list.map(pr => {
    const open = el('button', { type: 'button', onclick: () => { $('dlg').close(); closeProject().then(() => enter(pr, false)).catch(fail); } }, pr.name,
      el('small', { textContent: `${pr.media.kind === 'video' ? 'Video' : 'Foto'} · ${pr.media.kind === 'video' ? pr.frames.length + ' markierte Bilder · ' : ''}${new Date(pr.updated).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}` }));
    return el('div', { className: 'proj' }, open, btn('Löschen', () => dialog('Projekt löschen?', p(`„${pr.name}“ wird von diesem Gerät gelöscht. Das lässt sich nicht rückgängig machen.`), [['Löschen', async () => { await store.remove(pr.id); showProjects(); }, 'danger'], ['Behalten', showProjects, 'primary']]), 'danger'));
  });
  dialog('Meine Projekte', rows.length ? rows : p('Noch keine Projekte. Lade zuerst ein Foto oder Video.'));
}

async function attachVideo(file) {
  if (!file) return;
  try {
    const m = await busy(() => media.openVideo(video, file)), old = st.project.media;
    if (m.w !== old.w || m.h !== old.h || Math.abs(m.duration - old.duration) > 0.25) {
      video.removeAttribute('src'); video.load();
      return dialog('Das ist ein anderes Video', p(`Zu diesem Projekt gehört „${old.name}“ (${clock(old.duration)} lang). Größe oder Länge passen nicht zusammen.`));
    }
    st.videoReady = true; st.still = null;
    await go(st.time + tol()); refresh();
  } catch (e) { if (e instanceof media.MediaError) await videoHelp(file); else fail(e); }
}

async function deliver(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob), a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast('Gespeichert: ' + name);
}
const safeName = () => st.project.name.replace(/[^\wäöüÄÖÜß-]+/g, '_').slice(0, 60) || 'projekt';
async function exportProject() { await deliver(await M.exportProject(st.project), `${FILE_SLUG}_${safeName()}.json`); }
async function exportPng() {
  const cur = current(), { w, h } = st.project.media, source = getSource();
  if (!source) return toast('Hier ist kein Bild geladen.');
  const k = Math.max(w, h) / 900, foot = Math.round(34 * k), c = el('canvas', { width: w, height: h + foot }), x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, w, h + foot);
  x.save(); x.beginPath(); x.rect(0, 0, w, h); x.clip();
  drawScene(x, { source, w, h, marks: cur.marks, values: cur.values, labels: cur.labels, estimated: cur.kind === 'estimated', tag: tagOf(cur), v: { s: 1, x: 0, y: 0 }, k, withBlade: st.project.settings.withBlade });
  x.restore();
  x.fillStyle = '#a9b4c0'; x.textBaseline = 'middle';
  let size = 14 * k; const text = `${APP_NAME} v${APP_VERSION} · Schätzung aus Kamerasicht`;
  x.font = `${size}px system-ui, sans-serif`;
  const tw = x.measureText(text).width; if (tw > w - 16 * k) x.font = `${size *= (w - 16 * k) / tw}px system-ui, sans-serif`;
  x.fillText(text, 8 * k, h + foot / 2);
  await deliver(await media.canvasToBlob(c, 'image/png'), `${FILE_SLUG}_${safeName()}${isVideo() ? '_' + st.time.toFixed(2).replace('.', '-') + 's' : ''}.png`);
}

// ---------- Werte ----------
let cache = null;                                   // wird bei jeder Änderung geleert
function current() {
  if (cache) return cache;
  const pr = st.project;
  const at = st.mode === 'mark' ? { kind: 'exact', marks: frame() } : M.marksAt(pr, st.run && st.run.pic ? st.run.t : st.time, tol());
  const raw = at.marks && G.measure(at.marks, { rows: st.playing ? 240 : 600, withBlade: pr.settings.withBlade });
  return cache = { ...at, values: raw ? G.roundResult(raw) : null, labels: raw ? raw.labels : null };
}

// ---------- Rückgängig ----------
const snap = () => ({ frames: M.cloneFrames(st.project.frames), track: st.project.track, frameId: st.frameId, redo: st.project.redo || [] });
function push(before) { st.undo.push(before); if (st.undo.length > 100) st.undo.shift(); st.redo = []; }
function edit(fn) { const b = snap(); fn(); push(b); changed(); }
function changed() {
  const f = frame();
  if (f && f.zones.auto && M.isComplete(f)) f.zones.five = G.suggestFive(f);
  cache = null; saveSoon(); refresh();
}
async function travel(from, to) {
  if (gesture || st.run) return;
  if (st.live) pause();
  if (!from.length) return;
  const s = from.pop(); to.push(snap());
  st.project.frames = s.frames; st.project.track = s.track; st.project.redo = s.redo; st.sel = null; st.taps = null; cache = null;
  if (st.mode === 'mark' && isVideo()) {
    const f = s.frames.find(f => f.id === (st.project.frames.some(f => f.id === st.frameId) ? st.frameId : s.frameId));
    if (f) { st.frameId = f.id; if (Math.abs(f.t - st.time) > tol()) await showFrame(f); } else { st.mode = 'watch'; st.frameId = null; }
  }
  saveSoon(); refresh();
}

// ---------- Video ----------
const clock = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0').replace('.', ',')}`;
let want = null, seeking = null;
function go(t) {                                      // nur das jeweils letzte Ziel wird angesteuert
  want = Math.max(0, Math.min(t, st.project.media.duration));
  return seeking ||= (async () => {
    while (want !== null && st.videoReady) {
      const target = want, fps = st.project.media.fps; want = null;
      const real = await media.seek(video, target, fps);
      st.time = real ?? Math.max(0, target - 0.5 / fps);   // Ziele liegen in der Bildmitte
      cache = null; refreshTime(); draw();
    }
    want = null; seeking = null;
  })();
}
async function showFrame(f) {
  if (st.videoReady) await go(f.t + tol());
  else { st.time = f.t; await loadStill(f); cache = null; refreshTime(); draw(); }
}
let loopId = 0;
async function play() {
  if (!st.videoReady || st.playing || st.run || st.live) return;
  st.playing = true; refresh();
  const id = ++loopId;
  if (seeking) await seeking;
  if (id === loopId && (video.ended || st.time >= st.project.media.duration - 2 * tol() - 0.02)) await go(0);
  if (id !== loopId) return;                          // inzwischen wieder angehalten
  video.playbackRate = st.speed; watchFrames(id);
  try { await video.play(); } catch { if (id === loopId) pause(); }
}
function watchFrames(id) {
  const tick = (_, m) => {
    if (id !== loopId || !st.playing) return;
    st.time = m ? m.mediaTime : video.currentTime; cache = null; refreshTime(); followNet(); draw(); next();
  };
  const next = () => video.requestVideoFrameCallback ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(() => tick());
  next();
}
function halt() { st.playing = false; loopId++; video.pause(); if (st.live) endLive(); }
function pause() {
  if (!st.playing) return;
  halt(); cache = null;
  go(st.time + tol()).then(refresh); refresh();
}
video.addEventListener('ended', () => { if (st.playing) { st.time = st.project.media.duration; pause(); } });
function stepFrame(d) {
  pause();
  if (st.videoReady) go(st.time + (d > 0 ? 3 : -1) * tol()).then(refresh); else jumpKey(d);
}
function jumpKey(d) {
  pause();
  const list = [...st.project.frames].sort((a, b) => a.t - b.t);
  const f = d > 0 ? list.find(f => f.t > st.time + tol()) : list.reverse().find(f => f.t < st.time - tol());
  if (f) showFrame(f).then(refresh); else toast(d > 0 ? 'Keine weitere Markierung danach' : 'Keine Markierung davor');
}

// ---------- Tempo ----------
const SPEEDS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 4], times = v => String(v).replace('.', ',') + '×';
function setSpeed(v) {
  st.speed = v; if (!st.live) video.playbackRate = v;
  const s = $('tools').querySelector('.tempo select'); if (s) s.value = v;
}
const turnSpeed = d => setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, SPEEDS.indexOf(st.speed) + d))]);
function tempoRow() {
  const s = el('select', { ariaLabel: 'Tempo', onchange: () => setSpeed(+s.value) }, ...SPEEDS.map(v => el('option', { value: v, textContent: 'Tempo ' + times(v) }))); s.value = st.speed;
  const b = (t, d, l) => { const x = btn(t, () => turnSpeed(d)); x.setAttribute('aria-label', l); return x; };
  return el('div', { className: 'tempo' }, b('−', -1, 'Langsamer'), s, b('+', 1, 'Schneller'));
}

// ---------- Live ----------
// Das Video läuft langsam, während die KI im zweiten, unsichtbaren Video vorausrechnet.
let liveDone = Promise.resolve();
const startLive = () => withKi(() => runLive().catch(fail));
async function runLive() {
  if (st.run || st.live || !st.videoReady || st.mode !== 'watch') return;
  pause(); const pr = st.project, { fps, duration } = pr.media;
  await liveDone; if (seeking) await seeking;
  if (st.project !== pr || st.live || st.run || st.mode !== 'watch') return;
  const first = nextJob(pr, st.time >= duration - 0.1 ? 0 : st.time, duration, fps); if (!first) return;
  if (!st.slowed) { st.slowed = true; if (st.speed > 0.5) st.speed = 0.25; }     // beim ersten Mal von selbst langsam
  const L = st.live = { stop: false, front: first.front, ready: first.done, step: 0.1, ms: 0, rate: 0, waiting: true, text: '', before: snap(), old: pr.track, timer: 0, lock: null };
  const id = ++loopId; st.playing = true; refresh();
  if (Math.abs(first.start - st.time) > tol()) { if (st.time < duration - 0.1 && st.time > tol()) toast('Live startet bei der Markierung.'); await go(first.start + tol()); }
  if (L.stop) return;
  if (st.fitted) zoomNet();
  watchFrames(id); L.timer = setInterval(() => steer(L), 100);
  navigator.wakeLock?.request('screen').then(l => { if (L.stop) l.release(); else L.lock = l; }).catch(() => {});
  liveDone = feedLive(L, pr, first).catch(e => { if (!L.stop) { pause(); fail(e); } });
}
async function feedLive(L, pr, job) {
  const { fps, duration } = pr.media, stopped = () => L.stop; let n = 0;
  if (!job.done) { L.text = 'KI startet …'; await media.openTwin(twin, video.src); }
  while (!L.stop && !job.done) {
    const base = pr.track, fresh = [], cur = job; let gap = 0, began = 0;
    L.front = Math.max(L.front, cur.front);
    const step = () => { L.step = liveStep(L.ms || 400, st.speed, fps); gap = Math.max(gap, L.step); return L.step; };
    const list = { length: 0, [Symbol.iterator]: () => liveTimes(cur.key, cur.end, cur.open, fps, step) };
    await ki.analyse({
      media: pr.media, segments: [{ key: cur.key, times: list }], stopped, onStatus: t => { L.text = t; },
      show: async t => { began = performance.now(); const real = await media.seek(twin, t + tol(), fps); return { source: twin, t: real ?? t }; },
      onFrame: f => { fresh.push(f); pr.track = M.mergeTrack(base, fresh, [[cur.key.t + 1e-3, f.t + 1e-3]], gap); cache = null; if (++n % 4 === 0) refreshDots(); },
      onTime: t => { const dt = performance.now() - began; L.ms = L.ms ? L.ms * 0.8 + dt * 0.2 : dt; L.text = ''; if (t > L.front) L.front = t; },
    });
    if (L.stop) return;
    L.front = Math.max(L.front, cur.end);
    if (cur.end >= duration) break;
    job = nextJob(pr, cur.end, duration, fps);
  }
  if (!L.stop) { L.ready = true; L.text = ''; L.front = duration; refreshDots(); }
}
function steer(L) {                                   // Tempo an den Vorsprung der KI anpassen
  if (L.stop) return;
  const fps = st.project.media.fps, r = liveRate({ lead: L.front - video.currentTime, step: L.step, ms: L.ms || 1000, speed: st.speed, fps, waiting: L.waiting, ready: L.ready });
  if (!r) { if (!L.waiting) { L.waiting = true; L.rate = 0; video.pause(); } }
  else {
    L.rate = L.rate && !L.ready ? L.rate + (r - L.rate) * 0.15 : r; L.rate = Math.min(L.rate, st.speed);
    if (Math.abs(video.playbackRate / L.rate - 1) > 0.04) video.playbackRate = L.rate;
    if (L.waiting) { L.waiting = false; video.play().catch(() => { if (!L.stop && !video.ended) pause(); }); }
  }
  livePanel(L);
}
function livePanel(L) {
  if ($('kiInfo')) setText($('kiInfo'), L.text || (L.waiting ? 'KI rechnet voraus …' : L.rate < st.speed * 0.9 ? `Läuft mit ${times(L.rate.toFixed(2))}: schneller schafft es die KI hier nicht.` : `Läuft mit ${times(st.speed)}`) + (L.ms && !L.ready ? ` ${device()} · ${(L.ms / 1000).toFixed(2).replace('.', ',')} s je Bild` : ''));
}
function endLive() {
  const L = st.live; if (!L) return;
  L.stop = true; st.live = null; clearInterval(L.timer); L.lock?.release?.().catch(() => {});
  if (st.project.track !== L.old) { push(L.before); saveSoon(); }
}
function followNet() {                                // beim Abspielen bleibt das Tor in der Mitte
  if (!st.follow) return;
  const m = current().marks; if (!m || !G.isValidNet(m.corners)) return;
  const n = G.centroid(m.corners), v = st.view, f = v2 => v2 * 0.25;
  setView({ s: v.s, x: v.x + f(size.w / 2 - n.x * v.s - v.x), y: v.y + f(size.h / 2 - n.y * v.s - v.y) });
}

// ---------- Markieren ----------
let starting = false;
async function startMark() {
  if (starting) return;                               // Doppeltipp darf nicht zwei Markierungen anlegen
  starting = true;
  try { await beginMark(); } finally { starting = false; }
}
async function beginMark() {
  pause(); if (seeking) await seeking;
  const at = M.marksAt(st.project, st.time, tol()); st.markStart = { before: snap(), undo: st.undo.length, fresh: !at.frame };
  if (at.frame) { st.frameId = at.frame.id; st.step = M.isComplete(at.frame) ? 'goalie' : 'net'; }
  else {
    const src = getSource(); if (!src) return;
    const f = M.newFrame(st.time, await media.grabStill(src, st.project.media.w, st.project.media.h));
    const near = [...st.project.frames].filter(M.isComplete).sort((a, b) => Math.abs(a.t - f.t) - Math.abs(b.t - f.t))[0];
    const base = at.marks || near;
    if (base) {
      const c = JSON.parse(JSON.stringify({ ...base, image: null })), eps = st.project.media.w / 800;
      for (const s of [c.goalie, c.blade, ...c.holes]) if (s && !s.lid) { s.pts = G.simplify(s.pts, eps); s.lid = M.uid(); s.source = 'hand'; }
      Object.assign(f, { corners: c.corners, puck: c.puck, goalie: c.goalie, blade: c.blade, holes: c.holes, zones: { ...c.zones, auto: near.zones.auto } });
      if (!st.review) toast(at.kind === 'ki' ? 'Umriss der KI übernommen. Bitte verbessern.' : 'Vom nächsten markierten Bild übernommen. Bitte anpassen.');
    }
    const b = snap(); st.project.frames.push(f); st.project.frames.sort((x, y) => x.t - y.t); push(b);
    st.frameId = f.id; st.step = base ? 'goalie' : 'net';
  }
  st.marked = M.isComplete(frame()) ? markKey(frame()) : '';
  st.mode = 'mark'; st.target = 'goalie'; st.method = kiReady && !frame().goalie ? 'ki' : 'points'; st.sel = null; st.taps = null; changed();
}
// Liefert false, wenn beim Prüfen noch etwas fehlt und die Markierung offen bleibt.
function finish(quiet) {
  const pr = st.project, f = frame(), whole = !!f && M.isComplete(f), changed = whole && st.marked !== markKey(f);
  if (st.review && !quiet && f && !whole) { toast('Der Umriss ist noch nicht fertig. Schließ ihn oder drück „Verwerfen“.'); return false; }
  if (f && M.isEmpty(f)) { pr.frames = pr.frames.filter(x => x !== f); st.undo.pop(); }
  else if (st.review && f && !changed && st.markStart && st.markStart.fresh) dropMark();     // nur angesehen, nichts geändert
  else if (f && !whole && !quiet) toast('Noch unvollständig: Tor und geschlossener Umriss fehlen.');
  if (changed && isVideo() && Q.redoRange(pr, f.t)) pr.redo = [...(pr.redo || []).filter(t => t !== f.t), f.t];
  leaveMark();
  if (!changed || quiet || st.review || !isVideo() || !st.videoReady) return true;
  // Korrigiert: nur das Stück darum neu rechnen. Erste Markierung: gleich nach der Szene fragen.
  if (Q.pendingRanges(pr).length) redoNow(); else if (!pr.track && pr.frames.filter(M.isComplete).length === 1) askScene();
  return true;
}
function leaveMark() { st.mode = 'watch'; st.frameId = null; st.sel = null; st.taps = null; cache = null; saveSoon(); refresh(); }
function dropMark() { const m = st.markStart; st.project.frames = m.before.frames; st.undo.length = Math.min(st.undo.length, m.undo); st.redo = []; }
const redoNow = () => { const pr = st.project, list = Q.pendingRanges(pr); if (list.length) withKi(() => runAnalyse(list, pr.track.step, true).catch(fail)); };
const markKey = f => JSON.stringify([f.corners, f.goalie && f.goalie.pts, f.holes.map(h => h.pts)]);
function setStep(s) { st.step = s; st.sel = null; cache = null; refresh(); }
function shapes() {
  const f = frame();
  if (!f || st.step !== 'goalie') return [];
  return st.target === 'hole' ? f.holes : [f[st.target]].filter(Boolean);
}
const ownerOf = pt => shapes().find(s => s.pts.includes(pt));
function removeShape(s) {
  const f = frame();
  if (st.target === 'hole') f.holes = f.holes.filter(h => h !== s); else f[st.target] = null;
  st.sel = null;
}
function deletePoint() {
  const s = st.sel && ownerOf(st.sel); if (!s) return;
  edit(() => { if (s.pts.length <= (s.closed ? 3 : 1)) removeShape(s); else { s.pts.splice(s.pts.indexOf(st.sel), 1); st.sel = null; } });
}

// ---------- Gesten ----------
const pointers = new Map();
let gesture = null, pinch = null, penDown = false;
const toImage = q => ({ x: (q.x - st.view.x) / st.view.s, y: (q.y - st.view.y) / st.view.s });
const clampImg = q => ({ x: Math.min(st.project.media.w, Math.max(0, q.x)), y: Math.min(st.project.media.h, Math.max(0, q.y)) });
const local = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
function nearest(list, q, r) {
  let best = null, d = r / st.view.s;
  for (const c of list) { const v = Math.hypot(c.x - q.x, c.y - q.y); if (v <= d) { d = v; best = c; } }
  return best;
}
// Ziehen eines vorhandenen Punktes; der Abstand Finger-Punkt bleibt erhalten.
function dragPoint(pt, q, onTap) {
  const off = { x: pt.x - q.x, y: pt.y - q.y };
  return { focus: pt, move(n) { Object.assign(pt, clampImg({ x: n.x + off.x, y: n.y + off.y })); this.dirty = true; }, up() { if (!this.dirty && onTap) onTap(this); } };
}
function begin(q, r) {
  const f = frame();
  if (st.mode !== 'mark' || !f) return null;
  const ghost = add => ({ focus: { ...clampImg(q) }, move(n) { Object.assign(this.focus, clampImg(n)); }, up() { add({ ...this.focus }); this.dirty = true; } });
  if (st.step === 'net') {
    const c = nearest(f.corners, q, r); if (c) return dragPoint(c, q);
    if (f.corners.length >= 4) return null;
    return ghost(pt => { f.corners.push(pt); if (f.corners.length === 4) { f.corners = G.orderCorners(f.corners); if (!G.isValidNet(f.corners)) toast('Die Ecken passen nicht zusammen. Bitte verschieben.'); } });
  }
  if (st.step === 'puck') {
    if (f.puck && nearest([f.puck], q, r)) return dragPoint(f.puck, q);
    return ghost(pt => { f.puck = pt; });
  }
  if (st.step === 'zones') {
    const h = nearest(zoneHandles(f), q, r * 1.4), tf = G.netTransforms(f.corners); if (!h || !tf) return null;
    const z = f.zones, lim = (v, a, b) => Math.min(b, Math.max(a, v));
    return { focus: h, move(n) {
      const g = G.project(tf.toNet, n), x = g.x / G.NET_W, y = g.y / G.NET_H, o = z.five; this.dirty = true;
      if (h.key === 'midX') z.midX = lim(x, 0.05, 0.95);
      else if (h.key === 'midY') z.midY = lim(y, 0.1, 0.9);
      else { z.auto = false; if (h.key[0] === 'l') o[h.key] = lim(x, 0, o['r' + h.key[1]]); else o[h.key] = lim(x, o['l' + h.key[1]], 1); }
      this.focus = null;
    }, up() {} };
  }
  if (st.step !== 'goalie') return null;
  if (st.method === 'ki') {
    const line = st.path = [clampImg(q)];
    return { focus: line[0], cancel() { st.path = null; }, up() { st.path = null; kiTap(line); },
      move(n) { const c = clampImg(n), l = line[line.length - 1]; if (Math.hypot(c.x - l.x, c.y - l.y) * st.view.s >= 3) line.push(c); this.focus = c; } };
  }
  if (st.method === 'draw') {
    st.path = [clampImg(q)];
    return { focus: st.path[0], move(n) { const c = clampImg(n), l = st.path[st.path.length - 1]; if (Math.hypot(c.x - l.x, c.y - l.y) * st.view.s >= 1.5) st.path.push(c); this.focus = c; },
      cancel() { st.path = null; },
      up() {
        const pts = G.simplify(st.path, 1.3 / st.view.s); st.path = null;
        if (pts.length < 3 || Math.abs(G.signedArea(pts)) * st.view.s ** 2 < 60) return toast('Bitte einmal ganz um die Fläche herum zeichnen.');
        const s = M.newShape(pts, true);
        if (st.target === 'hole') f.holes.push(s); else f[st.target] = s;
        this.dirty = true; st.method = 'points';
      } };
  }
  const list = shapes(), open = list.find(s => !s.closed);
  // Solange der Umriss offen ist, setzt fast jeder Tipp einen neuen Punkt. Nur der erste Punkt fängt großzügig (Schließen).
  const pt = open ? (open.pts.length >= 3 && nearest([open.pts[0]], q, r * 0.7)) || nearest(open.pts, q, 8) : nearest(list.flatMap(s => s.pts), q, r);
  if (pt) {
    const s = ownerOf(pt), closes = !s.closed && pt === s.pts[0] && s.pts.length >= 3;
    st.sel = pt; return dragPoint(pt, q, g => { if (closes) { s.closed = true; st.sel = null; g.dirty = true; } });
  }
  let edge = null, d = r * 0.7 / st.view.s;
  if (!open) for (const s of list) s.pts.forEach((a, i) => { const v = G.segmentDistance(q, a, s.pts[(i + 1) % s.pts.length]); if (v < d) { d = v; edge = [s, i]; } });
  if (edge) { const n = { ...q }; edge[0].pts.splice(edge[1] + 1, 0, n); st.sel = n; const g = dragPoint(n, q); g.dirty = true; return g; }
  if (open) return ghost(n => { open.pts.push(n); st.sel = n; });
  const inside = list.find(s => G.pointInside(q, s.pts));
  if (inside) {
    const all = (st.target === 'goalie' ? [f.goalie, f.blade, ...f.holes] : [inside]).filter(Boolean).flatMap(s => s.pts); let last = q, far = false; st.sel = null;
    return { move(n) { if (!far && Math.hypot(n.x - q.x, n.y - q.y) * st.view.s < 7) return; far = true; for (const o of all) { o.x += n.x - last.x; o.y += n.y - last.y; } last = n; this.dirty = true; }, up() {} };
  }
  if (st.target !== 'hole' && list.length) { st.sel = null; return null; }
  return ghost(n => { const s = M.newShape([n]); if (st.target === 'hole') f.holes.push(s); else f[st.target] = s; st.sel = n; });
}
function live() { const f = frame(); if (f && f.zones.auto && M.isComplete(f)) f.zones.five = G.suggestFive(f); cache = null; draw(); }
function cancelGesture() {
  if (!gesture) return;
  if (gesture.cancel) gesture.cancel();
  if (gesture.before) st.project.frames = gesture.before.frames;
  gesture = null; st.lens = null; st.sel = null; cache = null;
}
cv.addEventListener('pointerdown', e => {
  if (!st.project || (penDown && e.pointerType === 'touch')) return;     // Handballen neben dem Pencil ignorieren
  e.preventDefault(); cv.setPointerCapture(e.pointerId);
  const q = local(e);
  if (e.pointerType === 'pen') { penDown = true; if (pointers.size) { pointers.clear(); pinch = null; cancelGesture(); } }
  pointers.set(e.pointerId, q);
  if (pointers.size === 2) { st.follow = false; cancelGesture(); const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v: { ...st.view } }; refresh(); return; }
  if (pointers.size > 2 || pinch) return;
  const before = st.mode === 'mark' ? snap() : null;
  const g = e.button === 0 ? begin(toImage(q), e.pointerType === 'mouse' ? 11 : 24) : null;
  if (g) { gesture = g; g.before = before; if (g.dirty) live(); } else { const v = { ...st.view }; gesture = { pan: true, move() {}, up() {}, start: q, v }; }
  setLens(q); draw();
});
const setLens = q => { st.lens = gesture && gesture.focus ? { p: gesture.focus, q } : null; };
cv.addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return;
  const q = local(e); pointers.set(e.pointerId, q);
  if (pinch) {
    if (pointers.size < 2) return;
    const [a, b] = [...pointers.values()], c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const s = limitScale(pinch.v.s * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d), k = s / pinch.v.s;
    setView({ s, x: c.x - (pinch.c.x - pinch.v.x) * k, y: c.y - (pinch.c.y - pinch.v.y) * k }); return;
  }
  if (!gesture) return;
  if (gesture.pan) st.follow = false;
  if (gesture.pan) return setView({ s: gesture.v.s, x: gesture.v.x + q.x - gesture.start.x, y: gesture.v.y + q.y - gesture.start.y });
  const list = st.path && e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  for (const c of list.length ? list : [e]) gesture.move(toImage(local(c)));
  setLens(q); live();
});
function pointerEnd(e) {
  if (e.pointerType === 'pen') penDown = false;
  if (!pointers.delete(e.pointerId)) return;
  if (pinch) { if (!pointers.size) pinch = null; return; }
  if (!gesture) return;
  if (e.type === 'pointercancel') { cancelGesture(); return refresh(); }
  const g = gesture; gesture = null; st.lens = null;
  g.up();
  if (g.dirty && !g.pan) { push(g.before); changed(); } else refresh();
}
cv.addEventListener('pointerup', pointerEnd);
cv.addEventListener('pointercancel', pointerEnd);
cv.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('gesturestart', e => e.preventDefault());
cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0018)), local(e)); }, { passive: false });

// ---------- Ansicht ----------
let size = { w: 1, h: 1 };
const fitScale = () => Math.min(size.w / st.project.media.w, size.h / st.project.media.h);
const limitScale = s => Math.min(Math.max(s, fitScale()), Math.max(fitScale() * 14, 4));
function setView(v) {
  const { w, h } = st.project.media, axis = (pos, len, room) => len <= room ? (room - len) / 2 : Math.min(room * 0.25, Math.max(room * 0.75 - len, pos));
  st.fitted = v.s <= fitScale() * 1.001; if (st.fitted) st.follow = false;
  st.view = { s: v.s, x: axis(v.x, w * v.s, size.w), y: axis(v.y, h * v.s, size.h) }; draw();
}
function zoomAt(f, c = null) {
  if (c) st.follow = false; else c = { x: size.w / 2, y: size.h / 2 };
  const s = limitScale(st.view.s * f), k = s / st.view.s;
  setView({ s, x: c.x - (c.x - st.view.x) * k, y: c.y - (c.y - st.view.y) * k });
}
function zoomNet() {                                    // Tor groß zeigen
  const m = current().marks; if (!m || !G.isValidNet(m.corners)) return false;
  const c = ki.cropFor(m.corners, st.project.media.w, st.project.media.h), z = 0.72, s = limitScale(Math.min(size.w / (c.w * z), size.h / (c.h * z))), n = G.centroid(m.corners);
  setView({ s, x: size.w / 2 - n.x * s, y: size.h / 2 - n.y * s }); st.follow = true; return true;
}
function resize() {
  if (!st.project) return;
  const old = size, dpr = Math.min(3, devicePixelRatio || 1);
  size = { w: stage.clientWidth, h: stage.clientHeight };
  if (!size.w || !size.h) return;
  cv.width = Math.round(size.w * dpr); cv.height = Math.round(size.h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (st.fitted) setView({ s: fitScale(), x: 0, y: 0 });
  else if (st.follow && zoomNet()) { /* Tor bleibt groß in der Mitte */ }
  else setView({ s: limitScale(st.view.s), x: st.view.x + (size.w - old.w) / 2, y: st.view.y + (size.h - old.h) / 2 });
  paint();                                            // sofort, sonst ist das Bild kurz leer
}
new ResizeObserver(resize).observe(stage);

function getSource() { if (st.run && st.run.pic) return st.run.pic; return st.project.media.kind === 'video' && st.videoReady ? video : st.still; }
let queued = false;
function draw() { if (!queued) { queued = true; requestAnimationFrame(paint); } }
function paint() {
  queued = false;
  if (!st.project) return;
  const cur = current(), { w, h } = st.project.media, v = st.view, source = getSource();
  ctx.fillStyle = '#0c0e10'; ctx.fillRect(0, 0, size.w, size.h);
  const marking = st.mode === 'mark';
  const scene = { source, w, h, marks: cur.marks, values: cur.values, labels: cur.labels, estimated: cur.kind === 'estimated', tag: tagOf(cur), withBlade: st.project.settings.withBlade,
    edit: marking ? { step: st.step, shapes: st.method === 'points' ? shapes() : [], sel: st.sel, path: st.path, taps: st.step === 'goalie' && st.method === 'ki' && st.taps ? st.taps : null } : null };
  drawScene(ctx, { ...scene, v, k: Math.min(1.4, Math.max(1, Math.min(size.w, size.h) / 600)), bounds: { x: Math.max(0, v.x), y: Math.max(0, v.y) } });
  if (st.lens) {
    const R = 62, { p: t, q } = st.lens, s = v.s * 2.6;
    let cx = q.x, cy = q.y - 112;
    if (cy < R + 4) { cy = Math.max(R + 4, q.y); cx = q.x + (q.x > size.w / 2 ? -118 : 118); }
    cx = Math.min(size.w - R - 4, Math.max(R + 4, cx));
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fillStyle = '#000'; ctx.fill(); ctx.clip();
    drawScene(ctx, { ...scene, v: { s, x: cx - t.x * s, y: cy - t.y * s }, lens: true });
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.beginPath();
    for (const [a, b] of [[-22, -6], [6, 22]]) { ctx.moveTo(cx + a, cy); ctx.lineTo(cx + b, cy); ctx.moveTo(cx, cy + a); ctx.lineTo(cx, cy + b); }
    ctx.stroke(); ctx.restore();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = '#ff8126'; ctx.stroke();
  }
  numbers(cur);
}

// ---------- KI ----------
const tagOf = cur => cur.kind === 'ki' ? (cur.low ? 'KI unsicher' : 'KI geschätzt') : cur.kind === 'estimated' ? 'geschätzt' : '';
// Vor dem ersten Laden fragen, weil es viele Daten sind.
function withKi(fn) {
  if (kiReady) return fn();
  dialog('KI einmalig laden', [p(`Die Goalie-Erkennung braucht einmalig ${ki.SIZE_MB} MB. Am besten im WLAN laden, danach geht sie auch ohne Internet.`), p('Deine Fotos und Videos bleiben auf diesem Gerät. Die KI rechnet nur hier.')],
    [['Jetzt laden', () => busy(async () => { await ki.start(say); kiReady = true; }).then(fn).catch(fail), 'primary'], ['Nicht jetzt', null]]);
}
function chooseKi() { withKi(() => { if (st.mode !== 'mark') return; st.target = 'goalie'; st.method = 'ki'; st.sel = null; st.taps = null; refresh(); }); }
let tapping = false;
// line: ein Strich über den Goalie. Ein kurzer Strich zählt als Tipp.
async function kiTap(line) {
  const f = frame(), source = getSource(); if (tapping || !f || !source) return;
  const pt = line[line.length - 1], xs = line.map(q => q.x), ys = line.map(q => q.y), long = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * st.view.s > 14;
  const old = f.goalie, g = old && old.closed && old.source === 'ki' && st.taps && st.taps.lid === old.lid ? st.taps : { plus: [], minus: [] };
  const drop = !long && g.plus.length && G.pointInside(pt, old.pts) && !f.holes.some(h => G.pointInside(pt, h.pts));
  const taps = { plus: drop ? [...g.plus] : [...g.plus, ...(long ? spread(line, g.plus.length ? 3 : 7) : [pt])], minus: drop ? [...g.minus, pt].slice(-3) : g.minus };
  // Das Modell nimmt höchstens 8 Punkte: ältere, die dicht bei anderen liegen, fallen weg.
  while (taps.plus.length + taps.minus.length > 8) {
    let k = 0, d = Infinity;
    taps.plus.slice(0, -1).forEach((a, i) => { const v = Math.min(...taps.plus.filter(b => b !== a).map(b => Math.hypot(a.x - b.x, a.y - b.y))); if (v < d) { d = v; k = i; } });
    taps.plus.splice(k, 1);
  }
  tapping = true;
  try {
    const s = await busy(() => ki.outline(source, st.project.media, f.corners, taps.plus, taps.minus, say), 'KI zeichnet den Umriss …');
    if (frame() !== f) return;
    if (!s) return toast('Hier wurde kein Goalie erkannt. Bitte noch einmal über den Goalie malen.');
    edit(() => {
      f.goalie = { ...M.newShape(s.pts, true), source: 'ki' };
      f.holes = [...f.holes.filter(h => h.source !== 'ki'), ...s.holes.map(h => ({ ...M.newShape(h, true), source: 'ki' }))];
      st.taps = { ...taps, lid: f.goalie.lid };
    });
  } catch (e) { fail(e); } finally { tapping = false; }
}

function bands(pr) {                                   // blau: von der KI berechnet, rot: unsicher
  const tr = pr.track; if (!tr) return [];
  const out = [], d = pr.media.duration, w = tr.step; let cur = null;
  const flush = () => { if (!cur) return; const i = el('i', { className: cur.low ? 'ki low' : 'ki' }); i.style.left = `calc(8px + (100% - 16px) * ${Math.max(0, cur.a / d)})`; i.style.width = `calc((100% - 16px) * ${Math.min(1, (cur.b - cur.a) / d)})`; out.push(i); };
  for (const f of tr.frames) {
    const low = f.low && !pr.frames.some(u => Math.abs(u.t - f.t) <= w * 1.5 && M.isComplete(u));
    if (cur && cur.low === low && f.t - cur.b <= w * 2.5) cur.b = f.t + w / 2;
    else { flush(); cur = { a: f.t - w / 2, b: f.t + w / 2, low }; }
  }
  flush(); return out;
}
// ---------- Stellen prüfen ----------
// Die Liste bleibt fest, damit man vor und zurück kann. Der Stand jeder Stelle wird aus dem Projekt abgelesen.
const stateOf = s => Q.spotState(st.project, s);
function startReview() {
  const list = Q.spots(st.project).sort((a, b) => a.t - b.t); if (!list.length) return;
  pause(); st.review = { list, i: 0 }; showSpot(0).then(() => { if (st.review && st.fitted) zoomNet(); });
}
async function showSpot(i) {
  const R = st.review; if (!R || i < 0 || i >= R.list.length) return;
  if (st.mode === 'mark' && !finish()) return;           // Änderungen werden beim Weitergehen übernommen
  pause(); R.i = i; const s = R.list[i], own = st.project.frames.find(f => M.isComplete(f) && stateOf(s) === 'fixed' && f.t >= s.from - st.project.track.step && f.t <= s.to + st.project.track.step);
  refresh(); await go((own ? own.t : s.t) + tol()); refresh();
}
function nextOpen() {                                   // zur nächsten offenen Stelle, sonst stehen bleiben
  const R = st.review, open = R.list.map((s, i) => stateOf(s) === 'open' ? i : -1).filter(i => i >= 0);
  if (open.length) return showSpot(open.find(i => i > R.i) ?? open[0]);
  toast('Alle Stellen geprüft.'); refresh();
}
function acceptSpot() {                                // „Passt so“
  const s = st.review.list[st.review.i], tr = st.project.track;
  edit(() => { st.project.track = { ...tr, frames: tr.frames.map(f => f.low && f.t >= s.from - 1e-6 && f.t <= s.to + 1e-6 ? { ...f, low: false } : f) }; });
  nextOpen();
}
async function fixSpot() { await showSpot(st.review.i); await startMark(); }
function takeSpot() { if (finish()) stateOf(st.review.list[st.review.i]) === 'open' ? toast('Nichts geändert.') : nextOpen(); }
function endReview() { if (st.mode === 'mark' && !finish()) return; st.review = null; refresh(); }
function reviewBar() {
  const R = st.review; $('review').hidden = !R; $('editor').classList.toggle('reviewing', !!R); if (!R) return;
  setText($('revText'), `Stelle ${R.i + 1} von ${R.list.length}`);
  $('revMarks').replaceChildren(...R.list.map((s, i) => { const o = stateOf(s) === 'open' || (st.mode === 'mark' && i === R.i); return el('i', { className: (i === R.i ? 'now ' : '') + (o ? '' : 'done'), textContent: o ? i + 1 : '✓' }); }));
  $('revPrev').disabled = R.i === 0; $('revNext').disabled = R.i === R.list.length - 1;
}
function reviewPanel() {
  const R = st.review, s = stateOf(R.list[R.i]), left = R.list.filter(q => stateOf(q) === 'open').length, wait = Q.pendingRanges(st.project).length;
  $('tools').replaceChildren(
    row(btn('Passt so', acceptSpot, left && s === 'open' ? 'primary' : '', s !== 'open'), btn(s === 'fixed' ? 'Nochmal ändern' : 'Verbessern', () => fixSpot().catch(fail))),
    row(wait || left ? btn('Neu berechnen', redoNow, left ? '' : 'primary', !wait) : btn('Statistik', showStats, 'primary'), btn('Prüfen beenden', endReview)), tempoRow());
}
function reviewHint() {
  const R = st.review, s = stateOf(R.list[R.i]), left = R.list.some(q => stateOf(q) === 'open');
  if (!left) return Q.pendingRanges(st.project).length ? 'Alles geprüft. Jetzt „Neu berechnen“ drücken.' : 'Alles geprüft.';
  return s === 'open' ? 'Passt der grüne Umriss zum Goalie?' : s === 'ok' ? 'Diese Stelle ist bestätigt.' : 'Verbessert. Neu gerechnet wird am Ende.';
}

// ---------- Statistik ----------
function sceneSelect(list, cur, onchange) {
  const s = el('select', { ariaLabel: 'Szene', onchange: () => onchange(list[+s.value]) }, ...list.map(([a, b], i) => el('option', { value: i, textContent: `Szene ${i + 1}: ${clock(a)} bis ${clock(b)}` }))); s.value = list.indexOf(cur); return s;
}
function showStats(pick) {
  pause(); const pr = st.project, list = S.scenes(pr), sc = Array.isArray(pick) ? pick : S.sceneAt(list, st.time), s = sc && S.sceneStats(pr, ...sc);
  if (!s) return toast('Noch keine Werte. Berechne zuerst eine Szene.');
  const jump = t => { $('dlg').close(); if (!st.videoReady) return toast('Zum Ansehen zuerst „Video wählen“ drücken.'); if (st.mode === 'watch') go(t + tol()).then(refresh); };
  const tile = (name, q) => { const b = el('button', { type: 'button', onclick: () => jump(q.t) }, el('small', { textContent: name }), el('b', { textContent: pct(q.covered) }), el('small', { textContent: `bei ${clock(q.t)} ›` })); return b; };
  const c = el('canvas', { className: 'curve', ariaLabel: 'Verlauf der Abdeckung. Antippen springt zur Stelle im Video.' }), info = el('p', { className: 'read' });
  const idle = 'Antippen springt zur Stelle im Video.'; info.textContent = idle; let at = null;
  const paintCurve = () => { const w = c.clientWidth, h = c.clientHeight, d = Math.min(3, devicePixelRatio || 1); if (!w) return; c.width = w * d; c.height = h * d; const x = c.getContext('2d'); x.scale(d, d); V.drawCurve(x, s, { x: 0, y: 0, w, h }, { at }); };
  const find = e => V.pointAt(s, V.timeAt(s, { x: 0, y: 0, w: c.clientWidth, h: c.clientHeight }, e.clientX - c.getBoundingClientRect().left));
  c.onpointermove = c.onpointerdown = e => { at = find(e); info.textContent = `${clock(at.t)}: ${at.covered === null ? 'keine Werte' : pct(at.covered) + ' abgedeckt' + (at.low ? ' (unsicher)' : '')}`; paintCurve(); };
  c.onpointerleave = () => { at = null; info.textContent = idle; paintCurve(); };
  c.onclick = e => jump(find(e).t);
  const bars = el('div', { className: 'bars' }, ...V.zoneRows(s).flatMap(r => { const i = el('i'); i.style.width = Math.max(1, r.share * 100) + '%'; return [el('span', { textContent: r.name }), el('div', {}, i), el('b', { textContent: pct(r.value) })]; }));
  dialog('Statistik', [...(list.length > 1 ? [sceneSelect(list, sc, showStats)] : []),
    el('div', { className: 'tiles' }, el('div', {}, el('small', { textContent: 'Ø Abgedeckt' }), el('b', { textContent: pct(s.covered) }), el('small', { textContent: `offen ${pct(s.open)}` })), tile('Bester', s.best), tile('Schwächster', s.worst)),
    el('div', { className: 'cols' }, el('section', {}, el('h3', { textContent: 'Abgedeckt im Verlauf' }), c, info), el('section', {}, el('h3', { textContent: 'Offen je Zone (Ø)' }), bars)),
    el('p', { className: 'sum', textContent: V.oftenText(s) + (V.noteText(s) ? ` ${V.noteText(s)}.` : '') + ' Schätzung aus Kamerasicht.' })],
  [['Als Bild speichern', () => media.canvasToBlob(V.drawSheet({ stats: s, name: pr.name, app: `${APP_NAME} v${APP_VERSION}` }), 'image/png').then(b => deliver(b, `${FILE_SLUG}_${safeName()}_Statistik.png`)).catch(fail), 'primary'], ['Schließen', null]]);
  $('dlg').classList.add('stats'); paintCurve(); new ResizeObserver(paintCurve).observe(c);
}

// ---------- Szene als MP4 ----------
function askVideo() {
  pause(); const pr = st.project, list = S.scenes(pr); let sc = S.sceneAt(list, st.time); if (!sc) return toast('Noch keine Werte. Berechne zuerst eine Szene.');
  if (!X.supported()) return dialog('Video speichern geht hier nicht', p('Dieser Browser kann keine MP4-Videos erstellen. Bitte iPhone oder iPad aktualisieren, am PC Edge oder Chrome benutzen.'));
  const speed = el('select', { ariaLabel: 'Tempo' }, ...SPEEDS.map(v => el('option', { value: v, textContent: 'Tempo ' + times(v) }))); speed.value = st.speed;
  const view = el('select', { ariaLabel: 'Ausschnitt' }, el('option', { value: 'net', textContent: 'Nah am Tor' }), el('option', { value: 'all', textContent: 'Ganzes Bild' }));
  const info = p(''), show = () => { const n = Math.max(1, Math.round(X.framePlan(...sc, pr.media.fps, +speed.value).total)); info.textContent = `Szene ${clock(sc[0])} bis ${clock(sc[1])}. Das fertige Video ist etwa ${n} Sekunde${n > 1 ? 'n' : ''} lang und hat keinen Ton.`; };
  speed.onchange = show; show();
  dialog('Video speichern', [p('Die Szene wird mit Umriss, Zonen und Prozenten als MP4 gespeichert.'), ...(list.length > 1 ? [sceneSelect(list, sc, v => { sc = v; show(); }), el('p', { className: 'gap' })] : []), view, el('p', { className: 'gap' }), speed, info],
    [['Video erstellen', () => runVideo(sc, +speed.value, view.value === 'net').catch(fail), 'primary'], ['Abbrechen', null]]);
  $('dlg').classList.add('flat');
}
// Fester Ausschnitt, in dem das Tor während der ganzen Szene Platz hat
function netView(pr, [a, b], full) {
  const { w, h } = pr.media, P = []; for (let i = 0; i <= 40; i++) { const m = M.marksAt(pr, a + (b - a) * i / 40, tol()).marks; if (m && G.isValidNet(m.corners)) P.push(...m.corners); }
  if (!P.length) return null;
  const xs = P.map(q => q.x), ys = P.map(q => q.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const cw = Math.max((x1 - x0) * 1.6, (y1 - y0) * 1.8 * w / h), ch = cw * h / w; if (cw >= w * 0.95) return null;
  const k = Math.max(1, 1280 / Math.max(cw, ch)), out = X.outputSize(cw * k, ch * k), s = out.w / cw, lim = (v, m) => Math.min(m, Math.max(0, v));
  return { out, v: { s, x: -lim((x0 + x1 - cw) / 2, w - cw) * s, y: -lim((y0 + y1 - ch) / 2, h - ch) * s } };
}
async function runVideo(sc, speed, close) {
  if (st.run || st.live || !st.videoReady || st.mode !== 'watch') return;
  const pr = st.project, { w, h, fps } = pr.media, whole = X.outputSize(w, h), { out, v } = (close && netView(pr, sc)) || { out: whole, v: { s: whole.w / w, x: 0, y: 0 } };
  const run = st.run = { stop: false, share: 0, text: 'Video wird erstellt …', pic: null, t: 0 }, began = performance.now(), back = st.time; let blob = null, error = null, lock = null;
  run.done = (async () => {
    try {
      lock = await navigator.wakeLock?.request('screen').catch(() => null);
      blob = await X.renderMp4({ ...out, plan: X.framePlan(...sc, fps, speed), stopped: () => run.stop,
        draw: async (x, t) => {
          await go(t + tol()); const cur = current();
          x.fillStyle = '#000'; x.fillRect(0, 0, out.w, out.h);
          drawScene(x, { source: video, w, h, marks: cur.marks, values: cur.values, labels: cur.labels, estimated: cur.kind === 'estimated', tag: tagOf(cur), v, k: Math.max(out.w, out.h) / 900, withBlade: pr.settings.withBlade, bounds: { x: 0, y: 0 } });
        },
        onProgress: q => { run.share = q; const s = (performance.now() - began) / 1000 * (1 / q - 1); run.text = q < 0.05 ? 'Video wird erstellt …' : `Video wird erstellt, noch etwa ${Math.max(1, Math.round(s))} Sekunden`; runPanel(); } });
    } catch (e) { error = e; }
    lock?.release?.().catch(() => {}); st.run = null; cache = null; await go(back + tol()); refresh();
    if (error) fail(error); else if (!blob) toast('Gestoppt. Es wurde kein Video gespeichert.');
    else if (st.project === pr) offerVideo(blob, `${FILE_SLUG}_${safeName()}_${sc[0].toFixed(1).replace('.', '-')}s.mp4`);
  })();
  refresh(); return run.done;
}
// Speichern braucht einen frischen Fingertipp, deshalb erst nach dem Rechnen fragen.
function offerVideo(blob, name) {
  const file = new File([blob], name, { type: 'video/mp4' }), share = matchMedia('(pointer:coarse)').matches && !!navigator.canShare?.({ files: [file] }), url = URL.createObjectURL(blob);
  const save = async () => {
    URL.revokeObjectURL(url); let done = true;
    try {
      if (share) await navigator.share({ files: [file] });
      else if (window.showSaveFilePicker) {
        const target = await showSaveFilePicker({ suggestedName: name, types: [{ description: 'MP4-Video', accept: { 'video/mp4': ['.mp4'] } }] }), out = await target.createWritable();
        await out.write(blob); await out.close(); toast('Video gespeichert.');
      } else await deliver(blob, name);
    } catch (e) { done = false; if (e.name !== 'AbortError') toast('Speichern hat nicht geklappt. Bitte noch einmal versuchen.'); }
    if (!done && st.project) offerVideo(blob, name);     // abgebrochen: Video nicht verlieren
  };
  dialog('Video ist fertig', [el('video', { src: url, controls: true, playsInline: true, muted: true, loop: true, className: 'preview' }), p(`${(blob.size / 1e6).toFixed(1).replace('.', ',')} MB. ` + (share ? 'Im Teilen-Menü „Video sichern“ antippen, dann liegt es in „Fotos“.' : 'Du wählst den Speicherort selbst, zum Beispiel einen USB-Stick.'))],
    [[share ? 'In Fotos sichern oder teilen' : 'Video speichern', save, 'primary'], ['Nicht speichern', () => URL.revokeObjectURL(url)]]);
  $('dlg').classList.add('flat');
}
// Ein Tipp genügt: Länge wählen, dann rechnet die KI los.
function askScene() {
  pause();
  const pr = st.project, d = pr.media.duration, fps = pr.media.fps, keys = pr.frames.filter(M.isComplete);
  const near = keys.reduce((m, f) => !m || Math.abs(f.t - st.time) < Math.abs(m.t - st.time) ? f : m, null); if (!near) return;
  const step = len => Math.max(1, Math.round(fps / (len <= 3 ? 15 : 10))) / fps;
  const time = len => { const s = Math.min(len, d) / step(len) * (ki.frameMs() || 1200) / 1000; return s < 50 ? `etwa ${Math.max(5, Math.round(s / 5) * 5)} Sekunden` : `etwa ${Math.max(1, Math.round(s / 60))} Min.`; };
  const run = len => { const [a, b] = Q.scene(near.t, len, d); withKi(() => runAnalyse([[a, b]], step(len), true).catch(fail)); };
  dialog('Welche Szene?', [p(`Die KI rechnet rund um die Markierung bei ${clock(near.t)}. Danach läuft die Szene in jedem Tempo mit Werten.`)],
    [...[3, 6, 10].filter(l => l < d - 0.5).map((l, i) => [`${l} Sekunden (rechnet ${time(l)})`, () => run(l), i ? '' : 'primary']), [`Ganzes Video (rechnet ${time(d)})`, () => run(d), d <= 3.5 ? 'primary' : ''], ['Nicht jetzt', null]]);
}
function askAnalyse() {
  pause();
  const pr = st.project, d = pr.media.duration, fps = pr.media.fps, keys = pr.frames.filter(M.isComplete);
  const near = keys.reduce((m, f) => !m || Math.abs(f.t - st.time) < Math.abs(m.t - st.time) ? f : m, null); if (!near) return;
  const opt = (value, textContent) => el('option', { value, textContent });
  const later = keys.find(f => f.t > near.t), part = el('select', { ariaLabel: 'Bereich' }, ...(d > 25 ? [opt('near', '10 Sekunden rund um die Markierung')] : []), opt('all', 'Ganzes Video'), ...(pr.track ? [opt('from', `Ab Markierung ${clock(near.t)}${later ? ' bis zur nächsten' : ''}`)] : []), ...(d > 25 ? [] : d > 11 ? [opt('near', '10 Sekunden rund um die Markierung')] : []));
  if (pr.track) part.value = 'from';
  const fine = el('select', { ariaLabel: 'Genauigkeit' }, opt('fast', 'Schnell: 10 Bilder pro Sekunde'), opt('all', 'Genau: jedes Bild (dauert länger)'));
  const info = p(''), step = () => (fine.value === 'fast' ? Math.max(1, Math.round(fps / 10)) : Math.max(1, Math.round(fps / 60))) / fps;
  const range = () => part.value === 'near' ? [Math.max(0, near.t - 5), Math.min(d, near.t + 5)] : part.value === 'from' ? [near.t, later ? later.t : d] : [0, d];
  const show = () => { const [a, b] = range(); info.textContent = `Das sind etwa ${Math.max(1, Math.round((b - a) / step()))} Bilder. Ein PC ohne starke Grafikkarte braucht ungefähr 1 Sekunde je Bild. Du kannst jederzeit stoppen, Fertiges bleibt.`; };
  part.onchange = fine.onchange = show; show();
  dialog('Video analysieren', [p('Die KI verfolgt Goalie und Tor von deinen Markierungen aus.'), part, el('p', { className: 'gap' }), fine, info],
    [['Starten', () => { const [a, b] = range(), s = step(); withKi(() => runAnalyse([[a, b]], s).catch(fail)); }, 'primary'], ['Abbrechen', null]]);
}
async function runAnalyse(ranges, step, jump) {      // ranges: Bereiche [von, bis], die sich nicht überlappen
  if (st.run || st.live || !st.videoReady || st.mode !== 'watch') return;
  const pr = st.project, end = pr.media.duration - 0.5 / pr.media.fps, segments = ranges.flatMap(([a, b]) => ki.plan(pr.frames.filter(M.isComplete), a, Math.min(b, end), step));
  if (!segments.length) return toast('In diesem Bereich gibt es nichts zu berechnen.');
  st.review = null;
  const before = snap(), old = pr.track, fresh = [], run = st.run = { stop: false, share: 0, text: 'KI startet …', pic: null, t: 0 };
  // Gezeigt wird immer das zuletzt fertige Bild, nicht das, an dem gerade gerechnet wird.
  const k = Math.min(1, 1280 / pr.media.w), buf = [0, 1].map(() => el('canvas', { width: Math.round(pr.media.w * k), height: Math.round(pr.media.h * k) })); let lock = null, ms = 0, count = 0, error = null;
  const left = segments.reduce((s, g) => s + g.times.length, 0);
  // Fertige Bilder ersetzen alte nur dort, wo wirklich neu gerechnet wurde.
  const put = () => {
    const spans = segments.map(g => { const t = fresh.filter(f => f.key === g).map(f => f.f.t); return t.length ? [Math.min(...t) - step / 2, Math.max(...t) + step / 2] : null; }).filter(Boolean);
    pr.track = M.mergeTrack(old, fresh.map(f => f.f), spans, step); cache = null;
  };
  run.done = (async () => {
    try {
      lock = await navigator.wakeLock?.request('screen').catch(() => null);
      let seg = null;
      await ki.analyse({
        media: pr.media, segments, stopped: () => run.stop, onStatus: t => { run.text = t; runPanel(); },
        show: async t => { seg = segments.find(g => g.key.t === t) || seg; await go(t + tol()); buf[0].getContext('2d').drawImage(video, 0, 0, buf[0].width, buf[0].height); return { source: video, t: st.time }; },
        onFrame: (f, share, dt) => {
          fresh.push({ f, key: segments.find(g => g.times.some(t => Math.abs(t - f.t) < step * 0.51)) || seg }); count++; ms = ms ? ms * 0.9 + dt * 0.1 : dt; run.share = share;
          const sec = Math.max(1, Math.round(ms * (left - count) / 1000));
          run.text = `Noch etwa ${sec > 90 ? Math.round(sec / 60) + ' Minuten' : sec + ' Sekunden'}`; run.speed = ms;
          buf.reverse(); run.pic = buf[1]; run.t = f.t;
          put(); draw(); if (count % 5 === 0) refresh(); else runPanel();
        },
      });
    } catch (e) { error = e; }
    lock?.release?.().catch(() => {});
    st.run = null; cache = null; for (const b of buf) b.width = 0;
    if (fresh.length) { put(); pr.track = Q.repairTrack(pr.track).track; cache = null; push(before); if (!run.stop && !error) pr.redo = (pr.redo || []).filter(t => !ranges.some(([a, b]) => t >= a - 1e-3 && t <= b + 1e-3)); saveSoon(); }
    if (jump && !error && !run.stop && st.project === pr) await go(ranges[0][0] + tol());
    refresh();
    if (error) fail(error);
    else { const n = Q.spots(pr).length; toast(run.stop ? 'Gestoppt. Fertige Bilder bleiben erhalten.' : n ? `Fertig. ${n === 1 ? 'Eine Stelle' : n + ' Stellen'} bitte kurz prüfen.` : 'Fertig. Drück auf Abspielen.'); }
  })();
  refresh();
  return run.done;
}
async function stopRun() { if (st.run) { st.run.stop = true; st.run.text = 'Wird gestoppt …'; runPanel(); await st.run.done; } }
const device = () => ki.device === 'GPU' ? 'Grafikkarte' : 'Prozessor';
function runPanel() {
  const r = st.run; if (!r) return;
  setText($('hint'), r.text);
  if (!$('tools').querySelector('progress')) $('tools').replaceChildren(el('progress', { max: 1, ariaLabel: 'Fortschritt' }), btn('Stoppen', () => stopRun(), 'danger'), el('small', { id: 'kiInfo' }));
  $('tools').querySelector('progress').value = r.share;
  setText($('kiInfo'), r.speed ? `${device()} · ${(r.speed / 1000).toFixed(2).replace('.', ',')} s je Bild` : '');
}

// ---------- Bedienfeld ----------
const zoneCells = {};
for (const z of G.ZONES) { zoneCells[z] = el('b', { textContent: '–' }); $('zones').append(el('div', {}, el('small', { textContent: ZONE_NAMES[z] }), zoneCells[z])); }
const setText = (e, t) => { if (e.textContent !== t) e.textContent = t; };
function numbers(cur) {
  const v = cur.values;
  setText($('cov'), v ? pct(v.covered) : '–'); setText($('opn'), v ? pct(v.open) : '–');
  for (const z of G.ZONES) setText(zoneCells[z], v ? pct(v.zones[z]) : '–');
  if (st.run) return;
  if (st.mode === 'watch') setText($('hint'), st.review && !st.playing ? reviewHint() : cur.kind === 'ki' ? (cur.low ? 'KI unsicher: bitte prüfen und verbessern.' : 'Von der KI geschätzt.') : cur.kind === 'estimated' ? 'Geschätzt zwischen zwei markierten Bildern.' : cur.kind === 'exact' ? (v ? 'Markiertes Bild.' : 'Markierung unvollständig.')
    : st.project.frames.length ? 'Hier gibt es keine Werte. Sie laufen zwischen markierten Bildern.' : 'Geh zur passenden Stelle und drück „Bild markieren“.');
}
function refreshTime() {
  if (!st.project || !isVideo()) return;
  if (document.activeElement !== $('seek') || !scrubbing) $('seek').value = st.time;
  setText($('clock'), clock(st.time));
}
function refreshDots() {
  const pr = st.project; if (!pr) return;
  $('dots').replaceChildren(...bands(pr), ...pr.frames.map(x => { const i = el('i', { className: M.isComplete(x) ? '' : 'open' }); i.style.left = `calc(8px + (100% - 16px) * ${x.t / pr.media.duration})`; return i; }));
}
let scrubbing = false;
function refresh() {
  if (!st.project) return;
  const pr = st.project, f = frame(), marking = st.mode === 'mark', vid = isVideo();
  $('editor').classList.toggle('marking', marking);
  $('editor').classList.toggle('editing', marking && ['net', 'puck', 'goalie'].includes(st.step));
  $('undo').disabled = !st.undo.length || !!st.run; $('redo').disabled = !st.redo.length || !!st.run;
  if (st.review && !pr.track) st.review = null;
  setText($('title'), pr.name); reviewBar();
  $('bar').hidden = !vid || marking; $('editor').classList.toggle('running', !!st.run);
  for (const id of ['menu', 'prevKey', 'nextKey', 'prevF', 'nextF']) $(id).disabled = !!st.run;
  if (vid) {
    $('seek').max = pr.media.duration; $('seek').disabled = $('play').disabled = !st.videoReady || !!st.run;
    $('play').innerHTML = st.playing ? ICON_PAUSE : ICON_PLAY; $('play').setAttribute('aria-label', st.playing ? 'Pause' : 'Abspielen');
    refreshDots();
    refreshTime();
  }
  const steps = $('steps');
  if (!marking) steps.replaceChildren();
  else {
    const done = { net: G.isValidNet(f.corners), puck: !!f.puck, goalie: !!f.goalie && f.goalie.closed };
    steps.replaceChildren(...(st.review ? [['net', 'Tor'], ['goalie', 'Goalie']] : [['net', '1 Tor'], ['puck', '2 Puck'], ['goalie', '3 Goalie'], ['result', '4 Ergebnis']]).map(([k, l]) => {
      const b = btn(l, () => setStep(k), `${st.step === k || (k === 'result' && st.step === 'zones') ? 'on' : ''} ${done[k] ? 'done' : ''}`); return b;
    }));
  }
  st.run ? runPanel() : marking ? markPanel(f) : watchPanel();
  if (stage.clientWidth !== size.w || stage.clientHeight !== size.h) resize();   // sofort, nicht erst beim ResizeObserver
  draw();
}
const bladeBtn = () => btn(st.project.settings.withBlade ? 'Kelle zählt mit' : 'Kelle zählt nicht', () => { st.project.settings.withBlade = !st.project.settings.withBlade; cache = null; saveSoon(); refresh(); }, st.project.settings.withBlade ? 'on' : '');
function watchPanel() {
  const t = $('tools');
  if (!st.videoReady) {
    const ex = M.marksAt(st.project, st.time, tol()).frame;
    t.replaceChildren(btn('Video wählen', () => $('fVideo').click(), 'primary'), ...(ex ? [btn('Markierung ändern', () => startMark().catch(fail))] : []), row(bladeBtn(), btn('Bild als PNG', () => exportPng().catch(fail))), ...(S.scenes(st.project).length ? [btn('Statistik', showStats)] : []));
    return;
  }
  if (st.live) { t.replaceChildren(btn('Anhalten', pause, 'primary'), tempoRow(), el('small', { id: 'kiInfo' })); livePanel(st.live); return; }
  const ex = !st.playing && M.marksAt(st.project, st.time, tol()).frame;
  $('editor').classList.toggle('scene', !st.review && S.scenes(st.project).length > 0);
  if (st.review && !st.playing) return reviewPanel();
  const n = st.playing ? 0 : Q.spots(st.project).length, wait = st.playing ? 0 : Q.pendingRanges(st.project).length, any = st.project.frames.some(M.isComplete), scene = any && S.scenes(st.project).length > 0;
  const mark = btn(ex ? 'Markierung ändern' : 'Bild markieren', () => startMark().catch(fail), any ? '' : 'primary'), again = btn('Neu berechnen', redoNow, n ? '' : 'primary');
  t.replaceChildren(...(!any ? [mark] : [n ? wait ? row(btn(`Stellen prüfen (${n})`, startReview, 'primary'), again) : btn(`Stellen prüfen (${n}) ›`, startReview, 'primary') : wait ? again : btn('Szene berechnen', askScene, scene ? '' : 'primary'),
    ...(scene ? [row(btn('Statistik', showStats), btn('Video speichern', askVideo))] : []), row(mark, btn('Live abspielen', startLive))]), tempoRow());
}
function markPanel(f) {
  const t = $('tools'), hint = $('hint'), say = (b, s) => hint.replaceChildren(el('b', { textContent: b }), ' ' + s);
  const next = (label, s, ok) => btn(label, () => setStep(s), ok ? 'primary' : '');
  if (st.step === 'net') {
    const n = f.corners.length, ok = G.isValidNet(f.corners);
    if (n < 4) say(['Oben links', 'Oben rechts', 'Unten rechts', 'Unten links'][n], 'antippen (Innenkante vom Tor).');
    else if (ok) say('Tor steht.', 'Ecken lassen sich ziehen.'); else say('Ecken prüfen:', 'So ergeben sie kein Tor.');
    t.replaceChildren(row(btn('Neu setzen', () => edit(() => { f.corners = []; }), '', !n), next('Weiter', st.review ? 'goalie' : 'puck', ok)));
  } else if (st.step === 'puck') {
    say('Puck', f.puck ? 'gesetzt. Zum Ändern ziehen oder neu tippen.' : 'antippen.');
    t.replaceChildren(row(btn('Entfernen', () => edit(() => { f.puck = null; }), '', !f.puck), next(f.puck ? 'Weiter' : 'Ohne Puck', 'goalie', !!f.puck)));
  } else if (st.step === 'goalie') {
    const name = { goalie: 'Umriss', hole: 'Loch', blade: 'Kelle' }[st.target], list = shapes(), open = list.find(s => !s.closed), draws = st.method === 'draw', byKi = st.method === 'ki';
    if (byKi) list.length ? say('Umriss fertig.', 'Fehlt etwas? Dort tippen. Zu viel? In die grüne Fläche tippen.') : say('Goalie übermalen:', 'grob über Maske, Trikot und beide Schoner.');
    else if (draws) say(name + ':', st.target !== 'hole' && list.length ? 'Neu umfahren ersetzt die alte Linie.' : 'mit einem Strich ganz umfahren.');
    else if (open) say(name + ':', open.pts.length < 3 ? 'Punkte am Rand entlang setzen.' : 'Weiter tippen, am Ende auf den ersten Punkt.');
    else if (st.sel) say('Punkt gewählt:', 'ziehen oder löschen.');
    else if (st.target === 'hole') say('Loch:', 'offene Lücke umranden, z. B. am Schläger.');
    else if (list.length) say(name + ' fertig.', 'Punkte ziehen, auf die Linie tippen für neue.');
    else say(name + ':', st.target === 'blade' ? 'Kelle umranden (freiwillig).' : 'Rand antippen, samt Ausrüstung.');
    const tb = (k, l) => btn(l, () => { st.target = k; st.sel = null; if ((k === 'goalie' && f.goalie) || (k !== 'goalie' && st.method === 'ki')) st.method = 'points'; refresh(); }, st.target === k ? 'on' : '');
    const mb = (k, l) => btn(l, () => { st.method = k; st.sel = null; refresh(); }, st.method === k ? 'on' : '');
    const whole = (st.sel && ownerOf(st.sel)) || open || (st.target === 'hole' ? list[list.length - 1] : list[0]);
    t.replaceChildren(row(tb('goalie', 'Umriss'), tb('hole', 'Loch' + (f.holes.length ? ` (${f.holes.length})` : '')), tb('blade', 'Kelle')), row(...(st.target === 'goalie' ? [btn('KI', () => chooseKi(), byKi ? 'on' : '')] : []), mb('points', 'Punkte'), mb('draw', st.target === 'goalie' ? 'Zeichnen' : 'Frei zeichnen')),
      row(open ? btn('Schließen', () => edit(() => { open.closed = true; st.sel = null; }), 'primary', open.pts.length < 3) : btn('Punkt löschen', deletePoint, '', !st.sel),
        btn(name + ' weg', () => edit(() => removeShape(whole)), 'danger', !whole)),
      st.review ? row(btn('Verwerfen', () => { dropMark(); leaveMark(); }), btn('Übernehmen', takeSpot, M.isComplete(f) ? 'primary' : '', !M.isComplete(f))) : next('Ergebnis', 'result', M.isComplete(f)));
  } else {
    const zones = st.step === 'zones', ok = M.isComplete(f);
    if (!ok) say('Es fehlt noch:', [!G.isValidNet(f.corners) && 'Tor', !(f.goalie && f.goalie.closed) && 'geschlossener Umriss'].filter(Boolean).join(' und ') + '.');
    else if (zones) say('Zonen:', 'blaue Punkte ziehen.'); else say('Fertig!', 'Grün ist abgedeckt, Rot ist offen.');
    t.replaceChildren(zones ? row(btn('Automatisch', () => edit(() => { f.zones = G.defaultZones(); })), btn('Fertig', () => setStep('result'), 'primary')) : row(bladeBtn(), btn('Zonen ändern', () => setStep('zones'), '', !ok)),
      ...(zones ? [] : [isVideo() ? row(btn('Bild als PNG', () => exportPng().catch(fail)), btn('Zum Video', () => finish(), 'primary')) : btn('Bild als PNG', () => exportPng().catch(fail), 'primary', !ok)]));
  }
}

function openMenu() {
  pause();
  const f = st.mode === 'mark' ? frame() : M.marksAt(st.project, st.time, tol()).frame, list = [['Projekt exportieren', () => exportProject().catch(fail)], ['Bild als PNG', () => exportPng().catch(fail)], ['Umbenennen', rename]];
  if (isVideo()) {
    list.push([`Bildrate: ${st.project.media.fps} pro Sekunde`, chooseFps]);
    if (st.videoReady && st.mode === 'watch' && st.project.frames.some(M.isComplete)) list.unshift([st.project.track ? 'Video neu analysieren' : 'Video analysieren', askAnalyse]);
    if (st.project.track) list.push(['KI-Analyse löschen', () => { edit(() => { st.project.track = null; }); toast('Gelöscht. Rückgängig ist möglich.'); }, 'danger']);
    if (f) list.push(['Markierung dieses Bildes löschen', () => { edit(() => { st.project.frames = st.project.frames.filter(x => x.id !== f.id); st.mode = 'watch'; st.frameId = null; st.sel = null; }); toast('Gelöscht. Rückgängig ist möglich.'); }, 'danger']);
  }
  list.push(['So geht’s', help], ['Schließen', null, 'primary']);
  dialog(st.project.name, p('Das Projekt wird automatisch auf diesem Gerät gespeichert.' + (isVideo() ? ' Das Video selbst wird nicht mitgespeichert.' : '')), list);
}
function rename() {
  const i = el('input', { value: st.project.name, maxLength: 80, ariaLabel: 'Name' });
  dialog('Projekt umbenennen', i, [['Speichern', () => { st.project.name = i.value.trim() || st.project.name; saveSoon(); refresh(); }, 'primary'], ['Abbrechen', null]]); i.select();
}
function chooseFps() {
  const s = el('select', { ariaLabel: 'Bildrate' }, ...media.FPS.map(f => el('option', { value: f, textContent: f + ' Bilder pro Sekunde', selected: f === st.project.media.fps })));
  dialog('Bildrate des Videos', [p('Die App misst die Bildrate selbst. Ändere sie nur, wenn „Ein Bild vor“ stehen bleibt oder Bilder überspringt.'), s], [['Übernehmen', () => { st.project.media.fps = +s.value; cache = null; saveSoon(); refresh(); }, 'primary'], ['Abbrechen', null]]);
}

// ---------- Verdrahtung ----------
document.querySelectorAll('.ver').forEach(e => { e.textContent = APP_VERSION; });
const pick = (id, fn) => { $(id).onchange = e => { const f = e.target.files[0]; e.target.value = ''; fn(f); }; };
pick('fMedia', openMedia); pick('fVideo', attachVideo); pick('fProject', importFile);
$('openMedia').onclick = () => $('fMedia').click();
$('importBtn').onclick = () => $('fProject').click();
$('openProjects').onclick = showProjects; $('helpBtn').onclick = help; $('transferBtn').onclick = transferHelp;
if (!matchMedia('(pointer:coarse)').matches) $('transferBtn').hidden = false;
$('goHome').onclick = () => closeProject().catch(fail);
$('undo').onclick = () => travel(st.undo, st.redo); $('redo').onclick = () => travel(st.redo, st.undo);
$('menu').onclick = openMenu;
$('revPrev').onclick = () => showSpot(st.review.i - 1); $('revNext').onclick = () => showSpot(st.review.i + 1);
$('play').onclick = () => st.playing ? pause() : play();
$('prevF').onclick = () => stepFrame(-1); $('nextF').onclick = () => stepFrame(1);
$('prevKey').onclick = () => jumpKey(-1); $('nextKey').onclick = () => jumpKey(1);
$('zIn').onclick = () => zoomAt(1.5); $('zOut').onclick = () => zoomAt(1 / 1.5); $('zFit').onclick = () => { if (!st.fitted || !zoomNet()) setView({ s: fitScale(), x: 0, y: 0 }); };
$('seek').oninput = e => { scrubbing = true; const t = +e.target.value; if (st.playing) halt(); go(t); };
$('seek').onchange = () => { scrubbing = false; (seeking || Promise.resolve()).then(refresh); };
addEventListener('keydown', e => {
  if (!st.project || st.run || !$('busy').hidden || $('dlg').open || /INPUT|SELECT/.test(e.target.tagName) && e.target.type !== 'range') return;
  const k = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey;
  if (cmd && k === 'z') travel(...(e.shiftKey ? [st.redo, st.undo] : [st.undo, st.redo]));
  else if (cmd && k === 'y') travel(st.redo, st.undo);
  else if (k === 'delete' || k === 'backspace') deletePoint();
  else if (st.mode === 'watch' && isVideo() && k === ' ') { if (e.target.tagName === 'BUTTON') e.target.blur(); st.playing ? pause() : play(); }
  else if (st.mode === 'watch' && st.videoReady && (k === '[' || k === ']')) turnSpeed(k === ']' ? 1 : -1);
  else if (st.mode === 'watch' && isVideo() && (k === 'arrowleft' || k === 'arrowright')) stepFrame(k === 'arrowright' ? 1 : -1);
  else return;
  e.preventDefault();
});
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); if ($('busy').hidden) openMedia(e.dataTransfer.files[0]); });
document.addEventListener('visibilitychange', () => { if (document.hidden && st.project && !st.run) { pause(); saveNow(); } });
addEventListener('pagehide', () => { if (saveTimer) saveNow(); });
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
