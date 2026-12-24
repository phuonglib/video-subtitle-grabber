// Đọc WebM (dữ liệu trình phát nạp vào MediaSource) thành các track để lib/mux.js ghi ra MP4.
// Hỗ trợ VP8 / VP9 / AV1 và Opus. Không mã hóa lại.
import { box, u32 } from './mux.js';
import { audioGeometry, videoGeometry } from './ts.js';

const EBML = 0x1a45dfa3;
const CLUSTER = 0x1f43b675;
// Phần tử chứa phần tử khác: đi thẳng vào trong, nhờ vậy cụm bị cắt dở hoặc không ghi kích thước vẫn đọc được.
const OPEN = new Set([0x18538067, CLUSTER, 0x1549a966, 0x1654ae6b]);
const SKIP = new Set([EBML, 0xec, 0xbf, 0xa7, 0xab, 0xaf, 0x5854, 0x1c53bb6b, 0x114d9b74, 0x1043a770, 0x1941a469, 0x1254c367, 0x4d80, 0x5741, 0x4489, 0x4461, 0x7ba9, 0x73a4, 0x7384]);

export const isWebm = (u8, p = 0) => u8[p] === 0x1a && u8[p + 1] === 0x45 && u8[p + 2] === 0xdf && u8[p + 3] === 0xa3;

/** Phần tử tại p: { id, body, end } (end = Infinity khi không ghi kích thước). */
function element(u8, p) {
  const n = Math.clz32(u8[p]) - 23;
  if (n > 4 || p + n >= u8.length) return null;
  let id = 0;
  for (let i = 0; i < n; i++) id = id * 256 + u8[p + i];
  p += n;
  const m = Math.clz32(u8[p]) - 23;
  if (m > 8 || p + m > u8.length) return null;
  let size = u8[p] & (0xff >> m);
  let all = size === 0xff >> m;
  for (let i = 1; i < m; i++) {
    size = size * 256 + u8[p + i];
    all &&= u8[p + i] === 0xff;
  }
  return { id, body: p + m, end: all ? Infinity : p + m + size };
}
function* inside(u8, a, b) {
  while (a < b) {
    const e = element(u8, a);
    if (!e || e.end > b) return;
    yield e;
    a = e.end;
  }
}
const uint = (u8, e) => u8.subarray(e.body, e.end).reduce((a, x) => a * 256 + x, 0);
const u16 = (...v) => Uint8Array.from(v.flatMap((x) => [(x >> 8) & 255, x & 255]));

// ---------- Mô tả codec trong MP4 ----------
const visual = (type, w, h, config) => box(type, u32(0), u16(0, 1), new Uint8Array(16), u16(w, h), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(0x18, 0xffff), config);
function vpEntry(type, w, h, frame) {
  // Tiêu đề khung hình VP9: frame_marker(2) profile(2)… cho biết profile và độ sâu màu.
  let profile = 0;
  let depth = 8;
  let sampling = 1;
  if (type === 'vp09') {
    let at = 2;
    const bit = () => (frame[at >> 3] >> (7 - (at++ & 7))) & 1;
    profile = bit() | (bit() << 1);
    if (profile === 3) bit();
    at += 4 + 24; // show_existing_frame, frame_type, show_frame, error_resilient, mã đồng bộ
    if (profile >= 2) depth = bit() ? 12 : 10;
    if (profile & 1) sampling = 3;
  }
  const area = w * h;
  const level = area <= 36864 ? 11 : area <= 122880 ? 21 : area <= 245760 ? 30 : area <= 552960 ? 31 : area <= 983040 ? 40 : area <= 2228224 ? 41 : area <= 8912896 ? 51 : 61;
  return visual(type, w, h, box('vpcC', u32(0x01000000), Uint8Array.from([profile, level, (depth << 4) | (sampling << 1), 1, 1, 1, 0, 0])));
}
function opusEntry(head, channels) {
  const d = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const family = head[18];
  const dops = box('dOps', Uint8Array.from([0, channels]), u16(d.getUint16(10, true)), u32(d.getUint32(12, true)), u16(d.getUint16(16, true)), head.slice(18, family ? 21 + channels : 19));
  return box('Opus', u32(0), u16(0, 1), u32(0, 0), u16(channels, 16, 0, 0), u32(48000 * 65536), dops);
}
/** Số mẫu (48 kHz) trong một gói Opus. */
function opusLength(u8, p) {
  const c = u8[p] >> 3;
  const frame = c < 12 ? [480, 960, 1920, 2880][c & 3] : c < 16 ? [480, 960][c & 1] : [120, 240, 480, 960][c & 3];
  const code = u8[p] & 3;
  return frame * (code === 0 ? 1 : code < 3 ? 2 : u8[p + 1] & 63);
}

function readEntry(u8, e, fail) {
  const t = { no: 0, codec: '', w: 0, h: 0, channels: 1, priv: null };
  for (const x of inside(u8, e.body, e.end)) {
    if (x.id === 0xd7) t.no = uint(u8, x);
    else if (x.id === 0x86) t.codec = String.fromCharCode(...u8.subarray(x.body, x.end)).replace(/\0+$/, '');
    else if (x.id === 0x63a2) t.priv = u8.slice(x.body, x.end);
    else if (x.id === 0x6d80) throw fail('encrypted');
    else if (x.id === 0xe0) {
      for (const y of inside(u8, x.body, x.end)) {
        if (y.id === 0xb0) t.w = uint(u8, y);
        if (y.id === 0xba) t.h = uint(u8, y);
      }
    } else if (x.id === 0xe1) for (const y of inside(u8, x.body, x.end)) if (y.id === 0x9f) t.channels = uint(u8, y);
  }
  return t;
}

/** chunks: [[kích thước, timestampOffset]…] của từng lần append. */
export function readWebm(u8, chunks, fail) {
  const starts = [];
  let at = 0;
  for (const [size, off] of chunks || [[u8.length, 0]]) {
    starts.push([at, off || 0]);
    at += size;
  }
  const isCluster = (p) => u8[p] === 0x1f && u8[p + 1] === 0x43 && u8[p + 2] === 0xb6 && u8[p + 3] === 0x75;
  // Chỗ chắc chắn bắt đầu một phần mới: lần append mở đầu bằng tiêu đề hoặc cụm.
  const sync = starts.map(([p]) => p).filter((p) => isWebm(u8, p) || isCluster(p));
  let si = 0;
  let ci = 0;
  let scale = 1; // mili giây cho mỗi đơn vị thời gian của file
  let entries = new Map();
  let clusterAt = 0;
  let offset = 0;
  let frags = new Map();
  const tracks = new Map();

  const block = (p, end, group) => {
    const n = trackNo(u8, p);
    if (!n) return;
    const e = entries.get(n.value);
    if (!e) return;
    const rel = ((u8[n.next] << 8) | u8[n.next + 1]) << 16 >> 16;
    const flags = u8[n.next + 2];
    if (flags & 0x06) throw fail('laced WebM');
    const pos = n.next + 3;
    if (pos >= end) return;
    const audio = e.codec === 'A_OPUS';
    const kind = audio ? 'soun' : 'vide';
    let t = tracks.get(kind);
    if (!t) tracks.set(kind, (t = { kind, scale: audio ? 48000 : 90000, lang: 0x55c4, geometry: audio ? audioGeometry() : videoGeometry(e.w, e.h), entries: [], frags: [], end: 0, ...(audio && { opus: { head: e.priv, channels: e.channels } }) }));
    const key = audio || (group ? !group.ref : !!(flags & 0x80));
    if (!e.entry) {
      if (!key) return; // chưa có khung hình đầy đủ nào để biết cách mô tả
      if (audio) e.entry = opusEntry(e.priv, e.channels);
      else if (e.codec === 'V_AV1') e.entry = visual('av01', e.w, e.h, box('av1C', e.priv));
      else e.entry = vpEntry(e.codec === 'V_VP8' ? 'vp08' : 'vp09', e.w, e.h, u8.subarray(pos, pos + 16));
    }
    let desc = t.entries.findIndex((x) => x.length === e.entry.length && x.every((b, i) => b === e.entry[i]));
    if (desc < 0) desc = t.entries.push(e.entry) - 1;
    let frag = frags.get(kind);
    if (!frag) {
      frags.set(kind, (frag = []));
      t.frags.push(frag);
    }
    const dts = Math.round((((clusterAt + rel) * scale) / 1000 + offset) * t.scale);
    frag.push({ u8, pos, size: end - pos, desc, dts, dur: audio ? opusLength(u8, pos) : 0, cts: 0, edit: 0, key });
  };

  for (let p = 0; p < u8.length; ) {
    while (si < sync.length && sync[si] <= p) si++;
    const next = sync[si] ?? u8.length;
    const e = element(u8, p);
    const known = e && (OPEN.has(e.id) || SKIP.has(e.id) || [0xa3, 0xa0, 0xe7, 0xae, 0x2ad7b1].includes(e.id));
    // Phần tử hỏng hoặc bị cắt giữa chừng → nhảy tới phần kế tiếp còn nguyên.
    if (!known || (!OPEN.has(e.id) && e.end > next)) {
      p = next;
      continue;
    }
    if (e.id === EBML) entries = new Map();
    if (e.id === CLUSTER) {
      frags = new Map();
      while (ci + 1 < starts.length && starts[ci + 1][0] <= p) ci++;
      offset = starts[ci][1];
    } else if (e.id === 0xe7) clusterAt = uint(u8, e);
    else if (e.id === 0x2ad7b1) scale = uint(u8, e) / 1e6;
    else if (e.id === 0xae) {
      const t = readEntry(u8, e, fail);
      if (!['A_OPUS', 'V_VP8', 'V_VP9', 'V_AV1'].includes(t.codec) || (['A_OPUS', 'V_AV1'].includes(t.codec) && !t.priv)) throw fail('WebM codec ' + t.codec);
      entries.set(t.no, t);
    } else if (e.id === 0xa3) block(e.body, e.end, null);
    else if (e.id === 0xa0) {
      const kids = [...inside(u8, e.body, e.end)];
      const b = kids.find((x) => x.id === 0xa1);
      if (b) block(b.body, b.end, { ref: kids.some((x) => x.id === 0xfb) });
    }
    p = OPEN.has(e.id) ? e.body : e.end;
  }

  // WebM không ghi thời lượng từng khung hình → lấy khoảng cách tới khung kế tiếp.
  const video = tracks.get('vide');
  if (video) {
    const all = video.frags.flat();
    all.forEach((s, i) => {
      const d = (all[i + 1]?.dts ?? 0) - s.dts;
      s.dur = d > 0 && d < video.scale ? d : all[i - 1]?.dur || video.scale / 25;
    });
  }
  for (const t of tracks.values()) {
    const last = t.frags.at(-1).at(-1);
    t.end = last.dts + last.dur;
  }
  return [...tracks.values()];
}
/** Số track ở đầu một khối dữ liệu. */
function trackNo(u8, p) {
  const n = Math.clz32(u8[p]) - 23;
  if (n > 8) return null;
  let value = u8[p] & (0xff >> n);
  for (let i = 1; i < n; i++) value = value * 256 + u8[p + i];
  return { value, next: p + n };
}
