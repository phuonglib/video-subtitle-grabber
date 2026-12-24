// Tìm nguồn tải của đúng thẻ <video> mà người dùng bấm.
import { stripQuery } from './group.js';

/**
 * hls: [{ url, dur, time }], files: [{ url, dur, time, format }] (dur = 0 khi không biết), theo mốc mới nhất trước.
 * Ưu tiên khớp thời lượng; không khớp được thì chỉ nhận khi trang có đúng một ứng viên chưa rõ thời lượng.
 */
export function chooseSource({ src = '', duration = 0, hls = [], files = [], videos = 1 }) {
  if (/^https?:/.test(src)) {
    const known = files.find((f) => stripQuery(f.url) === stripQuery(src));
    return { type: 'file', url: src, format: known?.format };
  }
  const near = (x) => x.dur && duration && Math.abs(x.dur - duration) < 1.5;
  const h = hls.find(near);
  if (h) return { type: 'hls', url: h.url };
  const f = files.find(near);
  if (f) return { type: 'file', url: f.url, format: f.format };
  const open = [...hls.filter((x) => !x.dur || !duration).map((x) => ({ type: 'hls', url: x.url })), ...files.filter((x) => !x.dur).map((x) => ({ type: 'file', url: x.url, format: x.format }))];
  return videos === 1 && open.length === 1 ? open[0] : null;
}
