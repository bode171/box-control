// Schreibt H.264-Bilder in eine MP4-Datei (nur Bild, ohne Ton). Reine Funktion ohne DOM.
const SCALE = 90000;
const u32 = (...v) => { const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint32(i * 4, x >>> 0)); return b; };
const u16 = (...v) => { const b = new Uint8Array(v.length * 2), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint16(i * 2, x)); return b; };
const text = s => Uint8Array.from(s, c => c.charCodeAt(0));
function join(parts) {
  const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0)); let o = 0;
  for (const x of parts) { out.set(x, o); o += x.length; }
  return out;
}
const box = (name, ...parts) => { const body = join(parts); return join([u32(body.length + 8), text(name), body]); };
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
// Aufeinanderfolgende gleiche Werte zusammenfassen: [[Anzahl, Wert], ...]
const runs = list => { const r = []; for (const v of list) { const l = r[r.length - 1]; if (l && l[1] === v) l[0]++; else r.push([1, v]); } return r; };

// samples: in der Reihenfolge des Encoders { data: Uint8Array, key, time } mit time = Anzeigezeit in Sekunden.
// avcC: Beschreibung vom Encoder, total: Gesamtlänge in Sekunden. Liefert Teile für einen Blob.
export function writeMp4({ samples, avcC, width, height, total }) {
  if (!samples.length || !avcC || !avcC.length) throw new Error('Das Video enthält keine Bilder.');
  const pts = samples.map(s => Math.round(s.time * SCALE)), dts = [...pts].sort((a, b) => a - b), len = Math.max(dts.at(-1) + 1, Math.round(total * SCALE));
  // Darf der Encoder Bilder umsortieren, liegt die Anzeigezeit später als die Reihenfolge in der Datei.
  const shift = Math.max(...dts.map((d, i) => d - pts[i])), offs = pts.map((p, i) => p + shift - dts[i]), dur = dts.map((d, i) => (dts[i + 1] ?? len) - d);
  const stts = runs(dur), ctts = runs(offs), keys = samples.map((s, i) => s.key ? i + 1 : 0).filter(Boolean);
  const entry = box('avc1', u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(0x18, 0xffff), box('avcC', avcC),
    box('colr', text('nclx'), u16(1, 1, 1), new Uint8Array([0])));
  const moov = offset => box('moov',
    box('mvhd', u32(0, 0, 0, SCALE, len, 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, u32(0, 0, 0, 0, 0, 0, 2)),
    box('trak',
      box('tkhd', u32(3, 0, 0, 1, 0, len, 0, 0), u16(0, 0, 0, 0), MATRIX, u32(width * 65536, height * 65536)),
      box('edts', box('elst', u32(0, 1, len, shift, 0x10000))),
      box('mdia',
        box('mdhd', u32(0, 0, 0, SCALE, len), u16(0x55c4, 0)),
        box('hdlr', u32(0, 0), text('vide'), u32(0, 0, 0), text('Video\0')),
        box('minf', box('vmhd', u32(1), u16(0, 0, 0, 0)), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
          box('stbl',
            box('stsd', u32(0, 1), entry),
            box('stts', u32(0, stts.length, ...stts.flat())),
            ...(offs.some(Boolean) ? [box('ctts', u32(0, ctts.length, ...ctts.flat()))] : []),
            box('stss', u32(0, keys.length, ...keys)),
            box('stsc', u32(0, 1, 1, samples.length, 1)),
            box('stsz', u32(0, 0, samples.length, ...samples.map(s => s.data.length))),
            box('stco', u32(0, 1, offset)))))));
  const head = box('ftyp', text('isom'), u32(0x200), text('isomiso2avc1mp41')), size = samples.reduce((s, x) => s + x.data.length, 0);
  const index = moov(head.length + moov(0).length + 8);
  return [head, index, u32(size + 8), text('mdat'), ...samples.map(s => s.data)];
}
