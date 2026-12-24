// Thêm một track lồng tiếng vào file MP4 có sẵn. Hình không bị mã hóa lại: dữ liệu cũ giữ nguyên vị trí,
// tiếng mới và mục lục (moov) mới được nối vào cuối. Tiếng gốc vẫn còn trong file như track phụ.
import { ascii, box, children, boxAt, MuxError, pick, trakBox, typeAt, u32 } from './mux.js';
import { aacEntry, audioGeometry } from './ts.js';

const view = (u8) => new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
const read = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());

/** Đọc mục lục của MP4 thường. fragmented = true → cần qua muxMp4 trước. */
export async function readMovie(blob) {
  let pos = 0;
  let moov = null;
  let fragmented = false;
  while (pos + 8 <= blob.size) {
    const h = await read(blob, pos, pos + 16);
    const v = view(h);
    let size = v.getUint32(0);
    if (size === 1 && h.length === 16) size = Number(v.getBigUint64(8));
    else if (size === 0) size = blob.size - pos;
    const type = typeAt(h, 4);
    if (size < 8 || (pos === 0 && !/^[a-z0-9 ]{4}$/i.test(type))) throw new MuxError('not MP4');
    if (type === 'moov') moov = { pos, u8: await read(blob, pos, pos + size) };
    if (type === 'moof') fragmented = true;
    if (moov && fragmented) break;
    pos += size;
  }
  if (!moov) throw new MuxError('no moov');
  const { u8 } = moov;
  const dv = view(u8);
  const root = boxAt(u8, dv, 0, u8.length);
  const kids = children(u8, dv, root);
  if (pick(kids, 'mvex')) fragmented = true;
  const mvhd = pick(kids, 'mvhd');
  const v1 = u8[mvhd.body] === 1;
  const scale = dv.getUint32(mvhd.body + (v1 ? 20 : 12));
  const duration = (v1 ? Number(dv.getBigUint64(mvhd.body + 24)) : dv.getUint32(mvhd.body + 16)) / scale;
  const traks = kids.filter((b) => b.type === 'trak').map((b) => {
    const tk = children(u8, dv, b);
    const mdia = children(u8, dv, pick(tk, 'mdia'));
    return { box: b, kids: tk, mdia, kind: typeAt(u8, pick(mdia, 'hdlr').body + 8) };
  });
  return { pos: moov.pos, u8, dv, kids, mvhd, scale, duration, traks, fragmented };
}

/** Bảng mẫu của track AAC đầu tiên: từng khối liền nhau trong file. null nếu không có. */
function audioTable({ u8, dv, traks, scale }) {
  const tr = traks.find((x) => x.kind === 'soun');
  if (!tr) return null;
  const stbl = children(u8, dv, pick(children(u8, dv, pick(tr.mdia, 'minf')), 'stbl'));
  const entry = children(u8, dv, pick(stbl, 'stsd'), 8)[0];
  if (entry?.type !== 'mp4a') return null;
  const esds = pick(children(u8, dv, entry, 28), 'esds');
  if (!esds) return null;
  // esds: ES(3) → DecoderConfig(4) → AudioSpecificConfig(5)
  let p = esds.body + 4;
  let asc = null;
  while (p < esds.end && !asc) {
    const tag = u8[p++];
    let len = 0;
    for (let i = 0; i < 4; i++) {
      const c = u8[p++];
      len = len * 128 + (c & 127);
      if (!(c & 128)) break;
    }
    if (tag === 3) p += 3;
    else if (tag === 4) p += 13;
    else if (tag === 5) asc = u8.slice(p, p + len);
    else p += len;
  }
  if (!asc) return null;
  const mdhd = pick(tr.mdia, 'mdhd');
  const ts = dv.getUint32(mdhd.body + (u8[mdhd.body] === 1 ? 20 : 12));
  const at = (b, i) => dv.getUint32(b.body + 4 + i * 4);
  const stsz = pick(stbl, 'stsz');
  const stsc = pick(stbl, 'stsc');
  const co = pick(stbl, 'stco') || pick(stbl, 'co64');
  const fixed = at(stsz, 0);
  const n = at(stsz, 1);
  const chunks = [];
  let s = 0;
  for (let c = 0, r = 0; c < at(co, 0) && s < n; c++) {
    while (r + 1 < at(stsc, 0) && at(stsc, 1 + (r + 1) * 3) <= c + 1) r++;
    const sizes = [];
    for (let k = at(stsc, 2 + r * 3); k > 0 && s < n; k--, s++) sizes.push(fixed || at(stsz, 2 + s));
    chunks.push({ offset: co.type === 'co64' ? Number(dv.getBigUint64(co.body + 8 + c * 8)) : at(co, 1 + c), sizes });
  }
  // Độ trễ / phần cắt đầu của track (edit list).
  let start = 0;
  const edts = pick(tr.kids, 'edts');
  const elst = edts && pick(children(u8, dv, edts), 'elst');
  if (elst) {
    const v1 = u8[elst.body] === 1;
    for (let i = 0, q = elst.body + 8; i < at(elst, 0); i++, q += v1 ? 20 : 12) {
      const media = v1 ? Number(dv.getBigInt64(q + 8)) : dv.getInt32(q + 4);
      if (media < 0) start += (v1 ? Number(dv.getBigUint64(q)) : dv.getUint32(q)) / scale;
      else {
        start -= media / ts;
        break;
      }
    }
  }
  const type = asc[0] >> 3;
  return { chunks, asc, start, channels: dv.getUint16(entry.body + 16), rate: ts, codec: `mp4a.40.${type || 2}` };
}

/** Bộ lấy mẫu lại có lọc (sinc 16 điểm) cho giọng đọc. */
export function resample(pcm, from, to) {
  const n = Math.floor((pcm.length * to) / from);
  const out = new Float32Array(n);
  if (from === to) {
    for (let i = 0; i < n; i++) out[i] = pcm[i] / 32768;
    return out;
  }
  const PH = 64;
  const T = 16;
  const cut = Math.min(1, to / from);
  const table = new Float32Array((PH + 1) * T);
  for (let f = 0; f <= PH; f++)
    for (let k = 0; k < T; k++) {
      const x = k - T / 2 + 1 - f / PH;
      const y = Math.PI * x * cut;
      table[f * T + k] = (Math.abs(y) < 1e-6 ? 1 : Math.sin(y) / y) * cut * (0.5 + 0.5 * Math.cos((Math.PI * x) / (T / 2)));
    }
  for (let i = 0; i < n; i++) {
    const x = (i * from) / to;
    const b = Math.floor(x);
    const f = Math.round((x - b) * PH) * T;
    let s = 0;
    for (let k = 0; k < T; k++) s += (pcm[b + k - T / 2 + 1] || 0) * table[f + k];
    out[i] = s / 32768;
  }
  return out;
}

/** Trộn: tiếng gốc nhỏ lại khi có giọng đọc. clips: [{ start, pcm: Int16Array, rate }] theo thứ tự, không chồng nhau. */
export function mixer(clips, rate, duck) {
  const items = clips.map((c) => ({ ...c, from: Math.round(c.start * rate), to: Math.round((c.start + c.pcm.length / c.rate) * rate) }));
  const zones = [];
  for (const c of items) {
    const a = c.from - 0.15 * rate;
    const last = zones[zones.length - 1];
    if (last && a - last[1] < 0.8 * rate) last[1] = c.to + 0.2 * rate;
    else zones.push([a, c.to + 0.2 * rate]);
  }
  const step = (1 - duck) / (0.15 * rate);
  let gain = 1;
  let z = 0;
  let k = 0;
  let voice = null;
  let pos = 0;
  return (l, r) => {
    for (let i = 0; i < l.length; i++, pos++) {
      while (z < zones.length && pos >= zones[z][1]) z++;
      const low = z < zones.length && pos >= zones[z][0];
      gain = low ? Math.max(duck, gain - step) : Math.min(1, gain + step);
      while (k < items.length && pos >= items[k].to) {
        items[k++].pcm = null;
        voice = null;
      }
      let v = 0;
      if (k < items.length && pos >= items[k].from) {
        voice ||= resample(items[k].pcm, items[k].rate, rate);
        v = voice[pos - items[k].from] || 0;
      }
      l[i] = Math.max(-1, Math.min(1, l[i] * gain + v));
      r[i] = Math.max(-1, Math.min(1, r[i] * gain + v));
    }
  };
}

const LANG3 = { vi: 'vie', en: 'eng', zh: 'zho', ja: 'jpn', ko: 'kor', fr: 'fra', de: 'deu', es: 'spa', pt: 'por', it: 'ita', ru: 'rus', th: 'tha', id: 'ind', hi: 'hin', ar: 'ara' };
const packLang = (l) => [...(LANG3[l] || 'und')].reduce((a, c) => a * 32 + c.charCodeAt(0) - 0x60, 0);

/** Ghép track AAC mới vào sau file. packets: Uint8Array[] (mỗi gói 1024 mẫu). */
export function appendAudio(blob, movie, { packets, asc, rate, lang }) {
  const { u8, dv, kids, mvhd, scale, traks } = movie;
  const total = packets.reduce((a, p) => a + p.length, 0);
  const head = total + 16 > 0xffffffff;
  const data = blob.size + (head ? 16 : 8);
  const samples = packets.map((p) => ({ size: p.length, len: 1024, dts: 0, cts: 0, edit: 0, key: true }));
  const chunks = [];
  let at = data;
  for (let i = 0; i < samples.length; i += 24) {
    const part = samples.slice(i, i + 24);
    chunks.push({ offset: at, count: part.length, desc: 0 });
    at += part.reduce((a, s) => a + s.size, 0);
  }
  const ids = traks.map((t) => {
    const h = pick(t.kids, 'tkhd');
    return dv.getUint32(h.body + (u8[h.body] === 1 ? 20 : 12));
  });
  const id = Math.max(0, ...ids) + 1;
  const track = { kind: 'soun', scale: rate, lang: packLang(lang), geometry: audioGeometry(), entries: [aacEntry(asc, 2, rate)], samples, chunks, start: 0, stop: Math.min(movie.duration || Infinity, (samples.length * 1024) / rate), begin: 0, ctsShift: 0 };
  const fresh = trakBox(track, id, 0, true, scale).bytes;
  const group = (b, tkhd, off = 0) => {
    const p = tkhd - off;
    b[p + (b[p] === 1 ? 47 : 35)] = 1; // cùng nhóm thay thế: trình phát chỉ phát một track tiếng
  };
  group(fresh, 16);
  const old = (t) => {
    const b = u8.slice(t.box.start, t.box.end);
    if (t.kind !== 'soun') return b;
    const h = pick(t.kids, 'tkhd').body;
    b[h - t.box.start + 3] &= ~1;
    group(b, h, t.box.start);
    return b;
  };
  const mv = u8.slice(mvhd.start, mvhd.end);
  mv.set(u32(id + 1), mv.length - 4);
  const rest = kids.filter((b) => b.type !== 'mvhd' && b.type !== 'trak').map((b) => u8.slice(b.start, b.end));
  const moov = box('moov', mv, ...traks.filter((t) => t.kind !== 'soun').map(old), fresh, ...traks.filter((t) => t.kind === 'soun').map(old), ...rest);
  const mdat = head ? new Uint8Array([...u32(1), ...ascii('mdat'), ...u32(Math.floor((total + 16) / 2 ** 32), (total + 16) % 2 ** 32)]) : new Uint8Array([...u32(total + 8), ...ascii('mdat')]);
  return new Blob([blob.slice(0, movie.pos + 4), ascii('free'), blob.slice(movie.pos + 8), mdat, ...packets, moov], { type: 'video/mp4' });
}

/** Trả về file MP4 mới có tiếng lồng. Cần WebCodecs (chạy trong trang extension). */
export async function dubMovie(blob, movie, clips, { duck = 0.15, lang, signal, onProgress } = {}) {
  let table = audioTable(movie);
  if (table && !(await AudioDecoder.isConfigSupported({ codec: table.codec, sampleRate: table.rate, numberOfChannels: table.channels, description: table.asc }).catch(() => ({}))).supported) table = null;
  const last = clips[clips.length - 1];
  const seconds = movie.duration || (last ? last.start + last.pcm.length / last.rate : 0);
  let rate = 48000;
  let failed = null;
  let pos = 0; // số mẫu đã trộn
  let end = 0;
  let mix = null;
  let encoder = null;
  let asc = null;
  const packets = [];
  const setup = (srcRate) => {
    rate = srcRate === 44100 ? 44100 : 48000;
    end = Math.ceil(seconds * rate);
    mix = mixer(clips, rate, duck);
    encoder = new AudioEncoder({
      output: (c, meta) => {
        const b = new Uint8Array(c.byteLength);
        c.copyTo(b);
        packets.push(b);
        if (meta?.decoderConfig?.description && !asc) {
          const d = meta.decoderConfig.description;
          asc = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
        }
      },
      error: (e) => (failed = e),
    });
    encoder.configure({ codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 2, bitrate: 160000 });
  };
  const emit = (l, r) => {
    const n = Math.min(l.length, end - pos);
    if (n <= 0) return;
    if (n < l.length) [l, r] = [l.subarray(0, n), r.subarray(0, n)];
    mix(l, r);
    const data = new Float32Array(n * 2);
    data.set(l);
    data.set(r, n);
    const a = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((pos / rate) * 1e6), data });
    encoder.encode(a);
    a.close();
    pos += n;
  };
  const silence = (n) => {
    for (; n > 0; n -= 4096) emit(new Float32Array(Math.min(n, 4096)), new Float32Array(Math.min(n, 4096)));
  };
  const breathe = async (codec, key) => {
    signal?.throwIfAborted();
    if (failed) throw failed;
    while (codec[key] > 60 || encoder?.encodeQueueSize > 60) {
      await new Promise((r) => setTimeout(r, 4));
      if (failed) throw failed;
    }
  };

  if (table) {
    let skip = 0;
    let frac = 0; // vị trí lẻ khi đổi tần số lấy mẫu
    let prev = [0, 0];
    const decoder = new AudioDecoder({
      output: (d) => {
        try {
          if (!encoder) {
            setup(d.sampleRate);
            if (table.start > 0) silence(Math.round(table.start * rate));
            else skip = Math.round(-table.start * rate);
          }
          const n = d.numberOfFrames;
          const ch = d.numberOfChannels;
          const planes = [];
          for (let c = 0; c < ch; c++) {
            const x = new Float32Array(n);
            d.copyTo(x, { planeIndex: c, format: 'f32-planar' });
            planes.push(x);
          }
          let l = planes[0];
          let r = ch > 1 ? planes[1] : planes[0].slice();
          if (ch >= 6) for (let i = 0; i < n; i++) (l[i] = l[i] * 0.7 + planes[2][i] * 0.5), (r[i] = r[i] * 0.7 + planes[2][i] * 0.5); // 5.1: đưa kênh thoại giữa về hai bên
          if (d.sampleRate !== rate) {
            const step = d.sampleRate / rate;
            const L = [];
            const R = [];
            for (; frac < n; frac += step) {
              const i = Math.floor(frac);
              const f = frac - i;
              const a = i ? [l[i - 1], r[i - 1]] : prev;
              L.push(a[0] + (l[i] - a[0]) * f);
              R.push(a[1] + (r[i] - a[1]) * f);
            }
            frac -= n;
            prev = [l[n - 1], r[n - 1]];
            l = Float32Array.from(L);
            r = Float32Array.from(R);
          }
          if (skip) {
            const k = Math.min(skip, l.length);
            skip -= k;
            l = l.subarray(k);
            r = r.subarray(k);
          }
          emit(l, r);
        } catch (e) {
          failed ||= e;
        } finally {
          d.close();
        }
      },
      error: (e) => (failed = e),
    });
    decoder.configure({ codec: table.codec, sampleRate: table.rate, numberOfChannels: table.channels, description: table.asc });
    let t = 0;
    for (let i = 0; i < table.chunks.length; i++) {
      const c = table.chunks[i];
      const u8 = await read(blob, c.offset, c.offset + c.sizes.reduce((a, b) => a + b, 0));
      let p = 0;
      for (const s of c.sizes) {
        decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round((t++ * 1024e6) / table.rate), data: u8.subarray(p, p + s) }));
        p += s;
      }
      await breathe(decoder, 'decodeQueueSize');
      if (i % 20 === 0) onProgress?.(i / table.chunks.length);
    }
    await decoder.flush();
    decoder.close();
    if (failed) throw failed;
  }
  if (!encoder) setup(48000);
  while (pos < end) {
    silence(Math.min(end - pos, rate * 10));
    await breathe(encoder, 'encodeQueueSize');
    onProgress?.(pos / end);
  }
  await encoder.flush();
  encoder.close();
  if (failed) throw failed;
  if (!packets.length || !asc) throw new MuxError('no audio');
  return appendAudio(blob, movie, { packets, asc, rate, lang });
}
