// Lồng tiếng: gom phụ đề thành câu, xếp giọng đọc khớp thời gian, tăng tốc mà không đổi cao độ.
const END = /[.!?…。！？]["'”’)\]]*$/;

/** Chữ thuần của một cue: bỏ thẻ, mô tả âm thanh ([Music], (cười)) và ký hiệu người nói. */
export function plain(text) {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\[[^\]]*\]|\([^)]*\)|[♪♫]/g, ' ')
    .replace(/^\s*(?:>>|-)\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Gom cue liền nhau thành câu. Trả về [{ start, end, text, cues: [vị trí…] }]. */
export function sentences(cues, { maxChars = 220, maxDur = 14, gap = 1.2 } = {}) {
  const out = [];
  let cur = null;
  cues.forEach((c, i) => {
    const text = plain(c.text);
    if (!text) return;
    const last = cur?.text;
    if (cur && !END.test(last) && c.start - cur.end < gap && last.length + text.length < maxChars && c.end - cur.start < maxDur) {
      if (!last.endsWith(text)) cur.text += ' ' + text; // phụ đề cuộn lặp lại dòng trước
      cur.end = Math.max(cur.end, c.end);
      cur.cues.push(i);
    } else out.push((cur = { start: c.start, end: c.end, text, cues: [i] }));
  });
  return out;
}

/** Chia bản dịch của một câu về lại các cue gốc, theo tỉ lệ độ dài. */
export function spread(text, sizes) {
  if (sizes.length === 1) return [text];
  const spaced = /\s/.test(text);
  const units = spaced ? text.split(/\s+/) : [...text];
  const total = sizes.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  let from = 0;
  return sizes.map((s, i) => {
    acc += s;
    const to = i === sizes.length - 1 ? units.length : Math.round((units.length * acc) / total);
    const part = units.slice(from, to).join(spaced ? ' ' : '');
    from = Math.max(from, to);
    return part;
  });
}

export const MAX_RATE = 1.6;
/** Tốc độ cần để đọc xong trước câu kế tiếp. */
export const fitRate = (dur, room) => Math.min(MAX_RATE, Math.max(1, room > 0 ? dur / room : MAX_RATE));

/**
 * clips: [{ start, dur }] theo thứ tự, end = độ dài video. Trả về [{ start, rate, dur }]:
 * câu dài được đọc nhanh hơn, còn dư thì đẩy câu sau lùi lại; không bao giờ chồng tiếng.
 */
export function schedule(clips, end = Infinity) {
  let free = 0;
  return clips.map((c, i) => {
    const start = Math.max(c.start, free);
    const next = clips[i + 1]?.start ?? end;
    const rate = fitRate(c.dur, next - start - 0.05);
    const dur = c.dur / rate;
    free = start + dur + 0.05;
    return { start, rate, dur };
  });
}

/** Tăng tốc giọng nói, giữ cao độ (WSOLA). */
export function stretch(pcm, rate, sampleRate = 24000) {
  if (rate <= 1.01) return pcm;
  const win = Math.round(sampleRate * 0.03) & ~1;
  const hop = win / 2;
  const seek = Math.round(sampleRate * 0.008);
  const n = Math.floor(pcm.length / rate);
  if (pcm.length < win * 3) return pcm;
  const out = new Float32Array(n + win);
  const hann = Float32Array.from({ length: win }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / win));
  let prev = 0;
  for (let o = 0; o < n; o += hop) {
    let at = Math.round(o * rate);
    if (o) {
      const want = prev + hop; // đoạn nối tiếp tự nhiên của khung trước
      let best = -Infinity;
      let pos = at;
      for (let d = -seek; d <= seek; d += 2) {
        const p = at + d;
        if (p < 0 || p + win > pcm.length || want + hop > pcm.length) continue;
        let s = 0;
        for (let i = 0; i < hop; i += 4) s += pcm[p + i] * pcm[want + i];
        if (s > best) [best, pos] = [s, p];
      }
      at = pos;
    }
    for (let i = 0; i < win && at + i < pcm.length; i++) out[o + i] += pcm[at + i] * (o === 0 && i < hop ? 1 : hann[i]);
    prev = at;
  }
  const type = pcm.constructor;
  const cut = out.subarray(0, n);
  return type === Float32Array ? cut : type.from(cut, (x) => Math.max(-32768, Math.min(32767, x)));
}

/** Bỏ khoảng lặng ở đầu và cuối đoạn đọc (Int16). */
export function trim(pcm, sampleRate = 24000) {
  const quiet = 330;
  let a = 0;
  let b = pcm.length;
  while (a < b && Math.abs(pcm[a]) < quiet) a++;
  while (b > a && Math.abs(pcm[b - 1]) < quiet) b--;
  const pad = Math.round(sampleRate * 0.03);
  return pcm.subarray(Math.max(0, a - pad), Math.min(pcm.length, b + pad));
}
