// Đọc MPEG-TS (đoạn HLS kiểu cũ: H.264 + AAC) thành các track cho lib/mux.js.
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
const WRAP = 2 ** 33;
export const isTs = (u8) => u8.length >= 188 && u8[0] === 0x47 && (u8.length === 188 || u8[188] === 0x47);

const be = (...v) => v.flatMap((x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]);
const bytesOf = (s) => [...s].map((c) => c.charCodeAt(0));
const boxed = (type, body) => [...be(body.length + 8), ...bytesOf(type), ...body];
const zeros = (n) => new Array(n).fill(0);
const geometry = (w, h) => Uint8Array.from(be(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000, w * 65536, h * 65536));

function spsSize(nal) {
  const b = [];
  for (let i = 1; i < nal.length; i++) if (!(nal[i] === 3 && nal[i - 1] === 0 && nal[i - 2] === 0)) b.push(nal[i]);
  let p = 24;
  const bit = () => ((b[p >> 3] >> (7 - (p++ & 7))) & 1) || 0;
  const bits = (n) => {
    let v = 0;
    while (n--) v = v * 2 + bit();
    return v;
  };
  const ue = () => {
    let n = 0;
    while (!bit() && n < 32) n++;
    return 2 ** n - 1 + bits(n);
  };
  const se = () => {
    const v = ue();
    return v & 1 ? (v + 1) / 2 : -v / 2;
  };
  ue();
  let chroma = 1;
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128].includes(b[0])) {
    chroma = ue();
    if (chroma === 3) bit();
    ue();
    ue();
    bit();
    if (bit())
      for (let i = 0; i < (chroma === 3 ? 12 : 8); i++)
        if (bit())
          for (let j = 0, last = 8, next = 8; j < (i < 6 ? 16 : 64); j++) {
            if (next) next = (last + se() + 256) % 256;
            last = next || last;
          }
  }
  ue();
  const poc = ue();
  if (poc === 0) ue();
  else if (poc === 1) {
    bit();
    se();
    se();
    for (let n = ue(); n > 0; n--) se();
  }
  ue();
  bit();
  const w = ue() + 1;
  const h = ue() + 1;
  const frame = bit();
  if (!frame) bit();
  bit();
  const crop = bit() ? [ue(), ue(), ue(), ue()] : [0, 0, 0, 0];
  const cx = chroma === 1 || chroma === 2 ? 2 : 1;
  const cy = (chroma === 1 ? 2 : 1) * (2 - frame);
  return [w * 16 - (crop[0] + crop[1]) * cx, h * 16 * (2 - frame) - (crop[2] + crop[3]) * cy];
}

function avcEntry(sps, pps) {
  const [w, h] = spsSize(sps);
  const len = (n) => [n.length >> 8, n.length & 255, ...n];
  const avcC = boxed('avcC', [1, sps[1], sps[2], sps[3], 0xff, 0xe1, ...len(sps), 1, ...len(pps)]);
  const body = [...zeros(6), 0, 1, ...zeros(16), w >> 8, w & 255, h >> 8, h & 255, ...be(0x480000, 0x480000, 0), 0, 1, ...zeros(32), 0, 24, 255, 255, ...avcC];
  return { entry: Uint8Array.from(boxed('avc1', body)), geometry: geometry(w, h) };
}

/** Mục mô tả AAC (mp4a + esds) từ AudioSpecificConfig. */
export function aacEntry(asc, channels, rate) {
  const tag = (t, body) => [t, 0x80, 0x80, 0x80, body.length, ...body];
  const esds = boxed('esds', [0, 0, 0, 0, ...tag(3, [0, 0, 0, ...tag(4, [0x40, 0x15, 0, 0, 0, ...be(0, 0), ...tag(5, [...asc])]), ...tag(6, [2])])]);
  return Uint8Array.from(boxed('mp4a', [...zeros(6), 0, 1, ...zeros(8), 0, channels, 0, 16, 0, 0, 0, 0, ...be(rate * 65536), ...esds]));
}
export const audioGeometry = () => geometry(0, 0);
export const videoGeometry = geometry;

function* nals(u8) {
  let from = -1;
  for (let i = 0; i + 2 < u8.length; i++) {
    if (u8[i + 2] > 1) i += 2;
    else if (u8[i] === 0 && u8[i + 1] === 0 && u8[i + 2] === 1) {
      if (from >= 0) yield trimEnd(u8, from, i);
      from = i + 3;
      i += 2;
    }
  }
  if (from >= 0) yield trimEnd(u8, from, u8.length);
}
function trimEnd(u8, a, b) {
  while (b > a && u8[b - 1] === 0) b--;
  return u8.subarray(a, b);
}
const same = (a, b) => a && a.length === b.length && a.every((x, i) => x === b[i]);
function join(list) {
  const out = new Uint8Array(list.reduce((a, x) => a + x.length, 0));
  let p = 0;
  for (const x of list) {
    out.set(x, p);
    p += x.length;
  }
  return out;
}

/** Thời gian 33 bit có thể quay vòng, hoặc nhảy khi ghép quảng cáo → nối liền mạch. */
function clock() {
  let shift = 0;
  let last = null;
  return (t, step) => {
    let x = t + shift;
    if (last !== null && Math.abs(x - last) > 10 * 90000) {
      shift += Math.abs(x + WRAP - last) < 10 * 90000 ? WRAP : last + step - x;
      x = t + shift;
    }
    return (last = x);
  };
}

export function readTs(u8, fail = (m) => new Error(m)) {
  let pmt = -1;
  const pes = new Map(); // pid → { type, list, cur }
  for (let p = 0; p + 188 <= u8.length; p += 188) {
    if (u8[p] !== 0x47) {
      while (p < u8.length && !(u8[p] === 0x47 && (p + 188 >= u8.length || u8[p + 188] === 0x47))) p++;
      if (p + 188 > u8.length) break;
    }
    const start = u8[p + 1] & 0x40;
    const pid = ((u8[p + 1] & 0x1f) << 8) | u8[p + 2];
    if (u8[p + 3] & 0xc0) throw fail('encrypted');
    let q = p + 4;
    if (u8[p + 3] & 0x20) q += 1 + u8[q];
    if (!(u8[p + 3] & 0x10) || q >= p + 188) continue;
    if (pid === 0 && start) {
      q += 1 + u8[q] + 8;
      while (q + 4 <= p + 188 && !(u8[q] | u8[q + 1])) q += 4;
      pmt = ((u8[q + 2] & 0x1f) << 8) | u8[q + 3];
    } else if (pid === pmt && start) {
      q += 1 + u8[q];
      const end = Math.min(p + 188, q + 3 + (((u8[q + 1] & 15) << 8) | u8[q + 2]) - 4);
      q += 12 + (((u8[q + 10] & 15) << 8) | u8[q + 11]);
      for (; q + 5 <= end; q += 5 + (((u8[q + 3] & 15) << 8) | u8[q + 4])) {
        const id = ((u8[q + 1] & 0x1f) << 8) | u8[q + 2];
        if (!pes.has(id)) pes.set(id, { type: u8[q], list: [], cur: null });
      }
    } else if (pes.has(pid)) {
      const s = pes.get(pid);
      if (start) {
        const f = u8[q + 7];
        const ts = (i) => ((u8[i] >> 1) & 7) * 2 ** 30 + (u8[i + 1] << 22) + ((u8[i + 2] >> 1) << 15) + (u8[i + 3] << 7) + (u8[i + 4] >> 1);
        const pts = f & 0x80 ? ts(q + 9) : null;
        s.cur = { pts, dts: f & 0x40 ? ts(q + 14) : pts, parts: [] };
        s.list.push(s.cur);
        q += 9 + u8[q + 8];
      }
      s.cur?.parts.push(u8.subarray(Math.min(q, p + 188), p + 188));
    }
  }
  const all = [...pes.values()].filter((s) => s.list.length);
  const video = all.find((s) => s.type === 0x1b);
  const audio = all.find((s) => s.type === 0x0f);
  if (!video && all.some((s) => [0x24, 0x02, 0x01].includes(s.type))) throw fail('TS video codec');
  const out = [];
  if (video) out.push(videoTrack(video.list));
  if (audio) out.push(audioTrack(audio.list));
  return out.filter((t) => t?.frags[0].length);
}

function videoTrack(list) {
  const track = { kind: 'vide', scale: 90000, lang: 0x55c4, geometry: null, entries: [], frags: [[]], end: 0 };
  const at = clock();
  let sps = null, pps = null, fresh = false;
  for (const f of list) {
    const units = [];
    let key = false;
    for (const n of nals(join(f.parts))) {
      const type = n[0] & 31;
      if (type === 7 && !same(sps, n)) [sps, fresh] = [n.slice(), true];
      else if (type === 8 && !same(pps, n)) [pps, fresh] = [n.slice(), true];
      else if (type < 7 && n.length) {
        if (type === 5) key = true;
        units.push(Uint8Array.from(be(n.length)), n);
      }
    }
    if (!units.length || !sps || !pps || f.pts === null) continue;
    if (fresh) {
      const e = avcEntry(sps, pps);
      track.entries.push(e.entry);
      track.geometry ||= e.geometry;
      fresh = false;
    }
    const data = join(units);
    const dts = at(f.dts, 3000);
    track.frags[0].push({ u8: data, pos: 0, size: data.length, desc: track.entries.length - 1, dts, dur: 3000, cts: (f.pts - f.dts + WRAP) % WRAP, edit: 0, key });
  }
  const s = track.frags[0];
  s.forEach((x, i) => s[i + 1] && (x.dur = Math.max(1, s[i + 1].dts - x.dts)));
  return track;
}

function audioTrack(list) {
  const track = { kind: 'soun', scale: 0, lang: 0x55c4, geometry: geometry(0, 0), entries: [], frags: [[]], end: 0 };
  const at = clock();
  let rest = new Uint8Array(0);
  let next = 0;
  for (const f of list) {
    const u8 = join([rest, ...f.parts]);
    let p = 0;
    let synced = f.pts === null;
    const carried = rest.length;
    while (p + 7 <= u8.length) {
      if (u8[p] !== 0xff || (u8[p + 1] & 0xf6) !== 0xf0) {
        p++;
        continue;
      }
      const size = ((u8[p + 3] & 3) << 11) | (u8[p + 4] << 3) | (u8[p + 5] >> 5);
      const head = u8[p + 1] & 1 ? 7 : 9;
      if (size <= head) {
        p++;
        continue;
      }
      if (p + size > u8.length) break;
      const ri = (u8[p + 2] >> 2) & 15;
      const ch = ((u8[p + 2] & 1) << 2) | (u8[p + 3] >> 6);
      if (!track.scale) {
        const type = (u8[p + 2] >> 6) + 1;
        track.scale = RATES[ri] || 44100;
        track.entries.push(aacEntry([(type << 3) | (ri >> 1), ((ri & 1) << 7) | (ch << 3)], ch || 2, track.scale));
      }
      if (!synced && p >= carried) {
        const t = Math.round((at(f.pts, 1920) * track.scale) / 90000);
        if (Math.abs(t - next) > 1024) next = t; // lệch nhỏ là do làm tròn, giữ mạch liền
        synced = true;
      }
      track.frags[0].push({ u8, pos: p + head, size: size - head, desc: 0, dts: next, dur: 1024, cts: 0, edit: 0, key: true });
      next += 1024;
      p += size;
    }
    rest = u8.slice(p);
  }
  return track.scale ? track : null;
}
