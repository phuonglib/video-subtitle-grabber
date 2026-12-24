// Ghép các luồng fMP4 (dữ liệu nạp vào MediaSource hoặc segment HLS) thành MỘT file MP4 thường:
// hình + tiếng chung file, bắt đầu từ giây 0, tua được. Không mã hóa lại.
//
// muxMp4([{ data: Uint8Array, chunks?: [[size, timestampOffset], …] }, …])
//   → { parts, size, start, end, gaps: [[từ, đến], …] }   (giây trên dòng thời gian của trình phát)
// Nhận cả MPEG-TS (H.264 + AAC) và WebM (VP8/VP9/AV1, Opus). Ném MuxError khi dữ liệu không ghép được (mã hóa, codec lạ…)
// → nơi gọi lưu file riêng.

import { isTs, readTs } from './ts.js';
import { isWebm, readWebm } from './webm.js';

export class MuxError extends Error {}

const MOVIE_SCALE = 10000;
const GAP = 1; // giây: hở ngắn hơn thì coi là liền mạch
const TOP = new Set(['ftyp', 'styp', 'sidx', 'ssix', 'moov', 'moof', 'mdat', 'emsg', 'free', 'skip', 'prft', 'mfra', 'uuid', 'udta', 'meta']);

// ---------- Đọc ----------
export const typeAt = (u8, p) => String.fromCharCode(u8[p], u8[p + 1], u8[p + 2], u8[p + 3]);

export function boxAt(u8, dv, p, end) {
  if (p + 8 > end) return null;
  let size = dv.getUint32(p);
  let head = 8;
  if (size === 1) {
    if (p + 16 > end) return null;
    size = Number(dv.getBigUint64(p + 8));
    head = 16;
  } else if (size === 0) size = end - p;
  if (size < head) return null;
  return { type: typeAt(u8, p + 4), start: p, body: p + head, end: p + size };
}
export function children(u8, dv, b, skip = 0) {
  const out = [];
  for (let p = b.body + skip; ; ) {
    const c = boxAt(u8, dv, p, b.end);
    if (!c || c.end > b.end) return out;
    out.push(c);
    p = c.end;
  }
}
export const pick = (list, type) => list.find((b) => b.type === type);

function readMoov(u8, dv, moov) {
  const kids = children(u8, dv, moov);
  const trex = new Map();
  const mvex = pick(kids, 'mvex');
  if (mvex)
    for (const b of children(u8, dv, mvex))
      if (b.type === 'trex') trex.set(dv.getUint32(b.body + 4), { sdi: dv.getUint32(b.body + 8), dur: dv.getUint32(b.body + 12), size: dv.getUint32(b.body + 16), flags: dv.getUint32(b.body + 20) });
  const map = new Map();
  for (const trak of kids.filter((b) => b.type === 'trak')) {
    const tk = children(u8, dv, trak);
    const tkhd = pick(tk, 'tkhd');
    const mdia = children(u8, dv, pick(tk, 'mdia'));
    const mdhd = pick(mdia, 'mdhd');
    const kind = typeAt(u8, pick(mdia, 'hdlr').body + 8);
    if (kind !== 'vide' && kind !== 'soun') continue;
    const stbl = pick(children(u8, dv, pick(mdia, 'minf')), 'stbl');
    const entries = children(u8, dv, pick(children(u8, dv, stbl), 'stsd'), 8);
    if (!entries.length) throw new MuxError('no sample entry');
    if (entries.some((e) => e.type === 'encv' || e.type === 'enca')) throw new MuxError('encrypted');
    let edit = 0;
    const edts = pick(tk, 'edts');
    const elst = edts && pick(children(u8, dv, edts), 'elst');
    if (elst) {
      const v1 = u8[elst.body] === 1;
      for (let i = 0, p = elst.body + 8; i < dv.getUint32(elst.body + 4); i++, p += v1 ? 20 : 12) {
        const mt = v1 ? Number(dv.getBigInt64(p + 8)) : dv.getInt32(p + 4);
        if (mt >= 0) {
          edit = mt;
          break;
        }
      }
    }
    const id = dv.getUint32(tkhd.body + (u8[tkhd.body] === 1 ? 20 : 12));
    const v1 = u8[mdhd.body] === 1;
    map.set(id, {
      kind,
      edit,
      scale: dv.getUint32(mdhd.body + (v1 ? 20 : 12)),
      lang: dv.getUint16(mdhd.body + (v1 ? 32 : 20)),
      geometry: u8.slice(tkhd.end - 44, tkhd.end), // ma trận xoay + rộng × cao
      entries: entries.map((e) => u8.slice(e.start, e.end)),
      trex: trex.get(id) || { sdi: 1, dur: 0, size: 0, flags: 0 },
    });
  }
  return map;
}

/** Đọc một luồng dữ liệu → các track { kind, scale, frags: [[sample…]…] }. */
function readStream({ data: u8, chunks }) {
  if (isTs(u8)) return readTs(u8, (m) => new MuxError(m));
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const starts = []; // [vị trí, timestampOffset] của từng lần append
  let at = 0;
  for (const [size, off] of chunks || [[u8.length, 0]]) {
    starts.push([at, off || 0]);
    at += size;
  }
  // Trình phát có thể đổi định dạng giữa chừng trong cùng một luồng → không ghép nửa vời.
  const kinds = new Set(starts.filter(([p]) => isWebm(u8, p) || typeAt(u8, p + 4) === 'ftyp').map(([p]) => isWebm(u8, p)));
  if (kinds.size > 1) throw new MuxError('mixed containers');
  if (isWebm(u8)) return readWebm(u8, chunks, (m) => new MuxError(m));
  const known = (p) => p + 8 <= u8.length && TOP.has(typeAt(u8, p + 4));
  let ci = 0;
  const offsetAt = (p) => {
    while (ci + 1 < starts.length && starts[ci + 1][0] <= p) ci++;
    return starts[ci][1];
  };
  const tracks = new Map(); // 'vide' | 'soun' → track
  let init = null;
  let seen = false;

  for (let p = 0; p < u8.length; ) {
    const b = known(p) ? boxAt(u8, dv, p, u8.length) : null;
    // Box hỏng hoặc bị cắt giữa chừng → nhảy tới lần append kế tiếp bắt đầu bằng một box hợp lệ.
    if (!b || (b.end < u8.length && !known(b.end)) || (b.end > u8.length && b.type !== 'mdat')) {
      const next = starts.find(([s]) => s > p && known(s));
      if (!next) break;
      p = next[0];
      continue;
    }
    if (b.type === 'moov') init = readMoov(u8, dv, b);
    else if (b.type === 'moof' && init) {
      seen = true;
      readMoof(u8, dv, b, init, tracks, offsetAt(p));
    }
    p = b.end;
  }
  if (!seen) throw new MuxError('not fragmented MP4');
  return [...tracks.values()].filter((t) => t.frags.length);
}

function readMoof(u8, dv, moof, init, tracks, offset) {
  const mdat = boxAt(u8, dv, moof.end, u8.length);
  const limit = mdat?.type === 'mdat' ? Math.min(mdat.end, u8.length) : u8.length;
  for (const traf of children(u8, dv, moof).filter((b) => b.type === 'traf')) {
    const kids = children(u8, dv, traf);
    const tfhd = pick(kids, 'tfhd');
    if (!tfhd) continue;
    const src = init.get(dv.getUint32(tfhd.body + 4));
    if (!src) continue;
    if (pick(kids, 'senc')) throw new MuxError('encrypted');
    const hf = dv.getUint32(tfhd.body) & 0xffffff;
    if (hf & 1) throw new MuxError('absolute data offsets');
    let q = tfhd.body + 8;
    const opt = (bit, def) => (hf & bit ? dv.getUint32((q += 4) - 4) : def);
    const sdi = opt(2, src.trex.sdi) || 1;
    const defDur = opt(8, src.trex.dur);
    const defSize = opt(0x10, src.trex.size);
    const defFlags = opt(0x20, src.trex.flags);

    let track = tracks.get(src.kind);
    if (!track) tracks.set(src.kind, (track = { kind: src.kind, scale: src.scale, lang: src.lang, geometry: src.geometry, entries: [], frags: [], end: 0 }));
    const entry = src.entries[sdi - 1] || src.entries[0];
    let desc = track.entries.findIndex((e) => e.length === entry.length && e.every((x, i) => x === entry[i]));
    if (desc < 0) desc = track.entries.push(entry) - 1;

    const k = track.scale / src.scale;
    const shift = offset * track.scale;
    const tfdt = pick(kids, 'tfdt');
    let raw = tfdt ? (u8[tfdt.body] === 1 ? Number(dv.getBigUint64(tfdt.body + 4)) : dv.getUint32(tfdt.body + 4)) : null;
    if (raw === null) raw = (track.end - shift) / k;

    const frag = [];
    let pos = mdat ? mdat.body : moof.end;
    for (const trun of kids.filter((b) => b.type === 'trun')) {
      const f = dv.getUint32(trun.body) & 0xffffff;
      const signed = u8[trun.body] === 1;
      const n = dv.getUint32(trun.body + 4);
      let r = trun.body + 8;
      if (f & 1) pos = moof.start + dv.getInt32((r += 4) - 4);
      const first = f & 4 ? dv.getUint32((r += 4) - 4) : null;
      for (let i = 0; i < n; i++) {
        const dur = f & 0x100 ? dv.getUint32((r += 4) - 4) : defDur;
        const size = f & 0x200 ? dv.getUint32((r += 4) - 4) : defSize;
        const flags = f & 0x400 ? dv.getUint32((r += 4) - 4) : i === 0 && first !== null ? first : defFlags;
        const cts = f & 0x800 ? (signed ? dv.getInt32((r += 4) - 4) : dv.getUint32((r += 4) - 4)) : 0;
        if (pos + size <= limit)
          frag.push({
            u8,
            pos,
            size,
            desc,
            dts: Math.round(raw * k + shift),
            dur: Math.round(dur * k),
            cts: Math.round(cts * k),
            edit: Math.round(src.edit * k),
            key: src.kind === 'soun' || !(flags & 0x10000),
          });
        pos += size;
        raw += dur;
      }
    }
    if (frag.length) {
      const last = frag[frag.length - 1];
      track.end = last.dts + last.dur;
      track.frags.push(frag);
    }
  }
}

// ---------- Sắp xếp ----------
/** Như SourceBuffer: dữ liệu nạp sau thay dữ liệu cũ ở cùng thời điểm. */
function resolve(track) {
  const covered = []; // khoảng [từ, đến) đã có dữ liệu mới hơn, rời nhau, tăng dần
  const kept = [];
  for (let i = track.frags.length - 1; i >= 0; i--) {
    const frag = track.frags[i];
    const from = frag[0].dts;
    const to = frag[frag.length - 1].dts + frag[frag.length - 1].dur;
    const near = covered.filter((c) => c[0] < to && c[1] > from);
    let broken = false; // thiếu khung hình tham chiếu → bỏ tới keyframe kế tiếp
    for (const s of frag) {
      const mid = s.dts + s.dur / 2;
      if (near.some((c) => c[0] <= mid && mid < c[1])) {
        broken = true;
        continue;
      }
      if (s.key) broken = false;
      if (!broken) kept.push(s);
    }
    let a = from;
    let b = to;
    let j = 0;
    while (j < covered.length && covered[j][1] < a) j++;
    let e = j;
    for (; e < covered.length && covered[e][0] <= b; e++) {
      a = Math.min(a, covered[e][0]);
      b = Math.max(b, covered[e][1]);
    }
    covered.splice(j, e - j, [a, b]);
  }
  kept.sort((x, y) => x.dts - y.dts);
  const firstKey = kept.findIndex((s) => s.key);
  if (firstKey < 0) throw new MuxError('no keyframe');
  const samples = kept.slice(firstKey);
  samples.forEach((s, i) => {
    const next = samples[i + 1];
    s.len = next ? Math.max(0, next.dts - s.dts) : s.dur || 1;
  });
  const gaps = [];
  samples.forEach((s) => {
    if (s.len - s.dur > GAP * track.scale) gaps.push([(s.dts + s.dur) / track.scale, (s.dts + s.len) / track.scale]);
  });
  let pts = Infinity;
  for (let i = 0; i < Math.min(samples.length, 64); i++) pts = Math.min(pts, samples[i].dts + samples[i].cts - samples[i].edit);
  if (samples[0].edit > 0) pts = Math.max(0, pts);
  const last = samples[samples.length - 1];
  let minCts = 0;
  for (const s of samples) if (s.cts < minCts) minCts = s.cts;
  return { ...track, frags: null, samples, gaps, ctsShift: -minCts, begin: pts, start: pts / track.scale, stop: (last.dts + last.len) / track.scale };
}

// ---------- Ghi ----------
export const u32 = (...v) => {
  const b = new Uint8Array(v.length * 4);
  const d = new DataView(b.buffer);
  v.forEach((x, i) => d.setUint32(i * 4, x >>> 0));
  return b;
};
export const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
export function box(type, ...parts) {
  const size = parts.reduce((a, x) => a + x.length, 8);
  const out = new Uint8Array(size);
  out.set(u32(size));
  out.set(ascii(type), 4);
  let p = 8;
  for (const x of parts) {
    out.set(x, p);
    p += x.length;
  }
  return out;
}
const table = (values) => {
  const b = new Uint8Array(values.length * 4);
  const d = new DataView(b.buffer);
  for (let i = 0; i < values.length; i++) d.setUint32(i * 4, values[i]);
  return b;
};
/** [[số lượng, giá trị]…] gộp các giá trị liền nhau giống nhau. */
function runs(samples, value) {
  const out = [];
  for (const s of samples) {
    const v = value(s);
    if (out.length && out[out.length - 1] === v) out[out.length - 2]++;
    else out.push(1, v);
  }
  return out;
}

const IDENTITY = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];

export function trakBox(t, id, t0, big, scale = MOVIE_SCALE) {
  const video = t.kind === 'vide';
  const mediaDur = t.samples.reduce((a, s) => a + s.len, 0);
  const wait = Math.round((t.start - t0) * scale);
  const shown = Math.max(1, Math.round((t.stop - t.start) * scale));
  const first = t.samples[0];
  const mediaTime = Math.max(0, t.begin + first.edit - first.dts + t.ctsShift);
  const edits = [...(wait > 0 ? [wait, 0xffffffff, 0x10000] : []), shown, mediaTime, 0x10000];

  const stsc = [];
  t.chunks.forEach((c, i) => {
    const n = stsc.length;
    if (!n || stsc[n - 2] !== c.count || stsc[n - 1] !== c.desc + 1) stsc.push(i + 1, c.count, c.desc + 1);
  });
  const offsets = big ? table(t.chunks.flatMap((c) => [Math.floor(c.offset / 2 ** 32), c.offset % 2 ** 32])) : table(t.chunks.map((c) => c.offset));
  const stts = runs(t.samples, (s) => s.len);
  const ctts = runs(t.samples, (s) => s.cts + t.ctsShift);
  const keys = [];
  t.samples.forEach((s, i) => s.key && keys.push(i + 1));
  const lang = new Uint8Array([t.lang >> 8, t.lang & 255, 0, 0]);
  return {
    duration: wait + shown,
    bytes: box(
      'trak',
      box('tkhd', u32(7, 0, 0, id, 0, wait + shown, 0, 0, 0, video ? 0 : 0x01000000), t.geometry),
      box('edts', box('elst', u32(0, edits.length / 3, ...edits))),
      box(
        'mdia',
        box('mdhd', u32(0, 0, 0, t.scale, mediaDur), lang),
        box('hdlr', u32(0, 0), ascii(t.kind), u32(0, 0, 0), ascii(video ? 'VideoHandler\0' : 'SoundHandler\0')),
        box(
          'minf',
          video ? box('vmhd', u32(1, 0, 0)) : box('smhd', u32(0, 0)),
          box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
          box(
            'stbl',
            box('stsd', u32(0, t.entries.length), ...t.entries),
            box('stts', u32(0, stts.length / 2), table(stts)),
            ...(ctts.length > 2 || ctts[1] ? [box('ctts', u32(0, ctts.length / 2), table(ctts))] : []),
            ...(keys.length < t.samples.length ? [box('stss', u32(0, keys.length), table(keys))] : []),
            box('stsc', u32(0, stsc.length / 3), table(stsc)),
            box('stsz', u32(0, 0, t.samples.length), table(t.samples.map((s) => s.size))),
            box(big ? 'co64' : 'stco', u32(0, t.chunks.length), offsets)
          )
        )
      )
    ),
  };
}

/** Gộp các khoảng hở của mọi track, bỏ trùng. */
function mergeGaps(list) {
  const out = [];
  for (const [a, b] of list.sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + GAP) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Đọc và sắp xếp mọi luồng: tối đa một track hình và một track tiếng. */
export function readTracks(streams) {
  const found = streams.flatMap(readStream);
  for (const kind of ['vide', 'soun']) if (found.filter((t) => t.kind === kind).length > 1) throw new MuxError(`several ${kind} tracks`);
  if (!found.length) throw new MuxError('no media');
  return found.map(resolve).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'vide' ? -1 : 1));
}

export const muxMp4 = (streams) => writeMp4(readTracks(streams));

export function writeMp4(tracks) {
  const t0 = Math.min(...tracks.map((t) => t.start));

  // Chia mỗi track thành khối ~0,5 giây rồi xếp xen kẽ hình / tiếng.
  const all = [];
  for (const t of tracks) {
    t.chunks = [];
    let c = null;
    for (const s of t.samples) {
      const time = s.dts / t.scale;
      if (!c || time - c.time >= 0.5 || c.desc !== s.desc) t.chunks.push((c = { time, desc: s.desc, count: 0, size: 0, samples: [] }));
      c.samples.push(s);
      c.count++;
      c.size += s.size;
    }
    all.push(...t.chunks);
  }
  all.sort((a, b) => a.time - b.time);
  const media = all.reduce((a, c) => a + c.size, 0);
  const big = media > 0xf0000000;

  const ftyp = box('ftyp', ascii('isom'), u32(0x200), ascii('isomiso2mp41'));
  const moovOf = () => {
    const traks = tracks.map((t, i) => trakBox(t, i + 1, t0, big));
    const dur = Math.max(...traks.map((x) => x.duration));
    return box('moov', box('mvhd', u32(0, 0, 0, MOVIE_SCALE, dur, 0x10000, 0x01000000, 0, 0, ...IDENTITY, 0, 0, 0, 0, 0, 0, tracks.length + 1)), ...traks.map((x) => x.bytes));
  };
  // Kích thước moov không phụ thuộc giá trị offset → dựng thử một lần để biết mdat bắt đầu ở đâu.
  for (const c of all) c.offset = 0;
  const mdatHead = media + 8 > 0xffffffff ? new Uint8Array([...u32(1), ...ascii('mdat'), ...u32(Math.floor((media + 16) / 2 ** 32), (media + 16) % 2 ** 32)]) : new Uint8Array([...u32(media + 8), ...ascii('mdat')]);
  let at = ftyp.length + moovOf().length + mdatHead.length;
  const parts = [ftyp, null, mdatHead];
  let run = null; // gộp các sample nằm liền nhau trong nguồn
  for (const c of all) {
    c.offset = at;
    at += c.size;
    for (const s of c.samples) {
      if (run && run.u8 === s.u8 && run.end === s.pos) run.end += s.size;
      else {
        if (run) parts.push(run.u8.subarray(run.pos, run.end));
        run = { u8: s.u8, pos: s.pos, end: s.pos + s.size };
      }
    }
  }
  if (run) parts.push(run.u8.subarray(run.pos, run.end));
  parts[1] = moovOf();

  const end = Math.max(...tracks.map((t) => t.stop));
  const gaps = mergeGaps([...(t0 > GAP ? [[0, t0]] : []), ...tracks.flatMap((t) => t.gaps)]);
  return { parts, size: at, start: t0, end, gaps, kinds: tracks.map((t) => (t.kind === 'vide' ? 'video' : 'audio')) };
}
