// Ghép bản ghi thành một file MP4 mở được bằng trình phát thông thường.
// Hình giữ nguyên. Tiếng Opus (YouTube…) được đổi sang AAC vì QuickTime và nhiều trình phát không đọc Opus trong MP4.
import { readTracks, writeMp4 } from './mux.js';
import { aacEntry } from './ts.js';

const RATE = 48000;

async function canAac(channels) {
  if (typeof AudioEncoder === 'undefined') return false;
  const r = await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: channels, bitrate: 160000 }).catch(() => null);
  return !!r?.supported;
}

/** Opus → AAC. Chỗ hở trong bản ghi thành khoảng lặng để tiếng không lệch hình. */
async function toAac(track, onProgress) {
  const channels = Math.min(2, track.opus.channels);
  const packets = [];
  let asc = null;
  let failed = null;
  let pos = 0; // số mẫu đã đưa vào bộ mã hóa
  const encoder = new AudioEncoder({
    output: (c, meta) => {
      const b = new Uint8Array(c.byteLength);
      c.copyTo(b);
      packets.push(b);
      const d = meta?.decoderConfig?.description;
      if (d && !asc) asc = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
    },
    error: (e) => (failed ||= e),
  });
  encoder.configure({ codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: channels, bitrate: 160000 });
  const emit = (planes) => {
    const n = planes[0].length;
    if (!n) return;
    const data = new Float32Array(n * channels);
    planes.forEach((x, i) => data.set(x, i * n));
    const a = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: n, numberOfChannels: channels, timestamp: Math.round((pos / RATE) * 1e6), data });
    encoder.encode(a);
    a.close();
    pos += n;
  };
  const base = track.samples[0].dts;
  const decoder = new AudioDecoder({
    output: (d) => {
      try {
        const n = d.numberOfFrames;
        const src = Array.from({ length: d.numberOfChannels }, (_, i) => {
          const x = new Float32Array(n);
          d.copyTo(x, { planeIndex: i, format: 'f32-planar' });
          return x;
        });
        const planes = Array.from({ length: channels }, (_, i) => src[i] || src[0]);
        // 5.1 (thứ tự của Opus: trái, giữa, phải…): đưa kênh thoại giữa về hai bên.
        if (src.length >= 6) for (let i = 0; i < n; i++) [planes[0][i], planes[1][i]] = [src[0][i] * 0.7 + src[1][i] * 0.5, src[2][i] * 0.7 + src[1][i] * 0.5];
        let ahead = Math.round((d.timestamp / 1e6) * RATE) - pos;
        if (ahead > RATE / 20) for (; ahead > 0; ahead -= 4096) emit(planes.map(() => new Float32Array(Math.min(ahead, 4096))));
        emit(planes);
      } catch (e) {
        failed ||= e;
      } finally {
        d.close();
      }
    },
    error: (e) => (failed ||= e),
  });
  decoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: track.opus.channels, ...(track.opus.channels > 2 && { description: track.opus.head }) });
  const all = track.samples;
  for (let i = 0; i < all.length; i++) {
    const s = all[i];
    decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(((s.dts - base) / RATE) * 1e6), data: s.u8.subarray(s.pos, s.pos + s.size) }));
    if (i % 50 === 0) {
      while (!failed && (decoder.decodeQueueSize > 100 || encoder.encodeQueueSize > 100)) await new Promise((r) => setTimeout(r, 4));
      if (failed) throw failed;
      onProgress?.(i / all.length);
    }
  }
  await decoder.flush();
  await encoder.flush();
  decoder.close();
  encoder.close();
  if (failed) throw failed;
  if (!asc || !packets.length) throw new Error('no AAC output');
  const samples = packets.map((u8, i) => ({ u8, pos: 0, size: u8.length, desc: 0, dts: base + i * 1024, dur: 1024, len: 1024, cts: 0, edit: 0, key: true }));
  return { ...track, opus: null, entries: [aacEntry(asc, channels, RATE)], samples, begin: base, ctsShift: 0, stop: (base + samples.length * 1024) / RATE };
}

/** streams như muxMp4. Trả về thêm `codec`: tên codec hình trong MP4 ('avc1', 'vp09'…). */
export async function muxRecording(streams, onProgress) {
  const tracks = readTracks(streams);
  for (let i = 0; i < tracks.length; i++) {
    if (!tracks[i].opus || !(await canAac(Math.min(2, tracks[i].opus.channels)))) continue;
    tracks[i] = await toAac(tracks[i], onProgress);
  }
  const video = tracks.find((t) => t.kind === 'vide');
  return { ...writeMp4(tracks), codec: video ? String.fromCharCode(...video.entries[0].subarray(4, 8)) : '' };
}
