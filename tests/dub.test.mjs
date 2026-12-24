import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plain, schedule, sentences, spread, stretch, trim } from '../lib/dub.js';
import { parseLines, readPcm } from '../lib/ai.js';
import { appendAudio, mixer, readMovie, resample } from '../lib/dubmux.js';
import { muxMp4 } from '../lib/mux.js';

test('sentences join split cues and drop sound descriptions', () => {
  const s = sentences([
    { start: 0, end: 1, text: 'Keep your' },
    { start: 1, end: 2, text: '<i>hands wet.</i>' },
    { start: 2, end: 3, text: '[Music]' },
    { start: 3, end: 4, text: '- Next step' },
    { start: 9, end: 10, text: 'after a pause' },
  ]);
  assert.deepEqual(s.map((x) => [x.start, x.end, x.text, x.cues]), [
    [0, 2, 'Keep your hands wet.', [0, 1]],
    [3, 4, 'Next step', [3]],
    [9, 10, 'after a pause', [4]],
  ]);
  assert.equal(plain('a &amp; b (cười)'), 'a & b');
});

test('spread keeps every word exactly once', () => {
  const text = 'Giữ cho đôi tay luôn ướt nhé';
  assert.equal(spread(text, [9, 10, 4]).join(' '), text);
  assert.equal(spread('手を濡らしてください', [3, 3]).join(''), '手を濡らしてください');
});

test('schedule never overlaps and speeds up long lines', () => {
  const p = schedule([{ start: 0, dur: 3 }, { start: 2, dur: 1 }, { start: 2.5, dur: 4 }, { start: 20, dur: 1 }]);
  assert.ok(p[0].rate > 1.4);
  for (let i = 1; i < p.length; i++) assert.ok(p[i].start >= p[i - 1].start + p[i - 1].dur);
  assert.equal(p[3].start, 20);
  assert.equal(p[3].rate, 1);
});

const tone = (hz, sec, rate = 24000) => Int16Array.from({ length: sec * rate }, (_, i) => 12000 * Math.sin((2 * Math.PI * hz * i) / rate));
const pitch = (x, rate) => {
  let n = 0;
  for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) n++;
  return (n * rate) / x.length;
};
test('stretch shortens speech without changing pitch; resample keeps pitch', () => {
  const out = stretch(tone(200, 2), 1.5);
  assert.ok(Math.abs(out.length / 24000 - 2 / 1.5) < 0.01);
  assert.ok(Math.abs(pitch(out, 24000) - 200) < 6, String(pitch(out, 24000)));
  const up = resample(tone(200, 1), 24000, 44100);
  assert.equal(up.length, 44100);
  assert.ok(Math.abs(pitch(up, 44100) - 200) < 3);
});

test('trim removes silence, mixer ducks the original only under the voice', () => {
  const quiet = new Int16Array(24000);
  const x = trim(Int16Array.from([...quiet, ...tone(200, 1), ...quiet]));
  assert.ok(Math.abs(x.length - 24000 * 1.06) < 300);
  const mix = mixer([{ start: 1, pcm: new Int16Array(24000), rate: 24000 }], 48000, 0.2);
  const l = new Float32Array(48000 * 4).fill(0.5);
  mix(l, l.slice());
  assert.ok(Math.abs(l[24000] - 0.5) < 1e-6);
  assert.ok(Math.abs(l[48000 * 1.5] - 0.1) < 1e-3);
  assert.ok(Math.abs(l[48000 * 3] - 0.5) < 1e-3);
});

test('AI replies: JSON with or without code fences, WAV and raw PCM', () => {
  assert.deepEqual(parseLines('```json\n{"lines":["a","b"]}\n```'), ['a', 'b']);
  assert.deepEqual(parseLines('["a"]'), ['a']);
  assert.throws(() => parseLines('sorry'));
  assert.deepEqual([...readPcm(new Uint8Array([1, 0, 255, 255])).pcm], [1, -1]);
});

const ff = spawnSync('ffmpeg', ['-version']).status === 0;
const probe = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f]));
const decodes = (f) => assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-map', '0', '-f', 'null', '-']).stderr.toString(), '');

test('MPEG-TS (B-frames, AAC) becomes a clean MP4 and accepts a dubbed track', { skip: !ff }, async () => {
  const d = mkdtempSync(join(tmpdir(), 'dub-'));
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=25:d=6', '-f', 'lavfi', '-i', 'sine=440:d=6:r=44100', '-c:v', 'libx264', '-bf', '2', '-g', '25', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', join(d, 'a.ts')]);
  const out = muxMp4([{ data: new Uint8Array(readFileSync(join(d, 'a.ts'))) }]);
  const mp4 = join(d, 'a.mp4');
  writeFileSync(mp4, Buffer.concat(out.parts));
  decodes(mp4);
  const a = probe(mp4);
  assert.deepEqual(a.streams.map((s) => s.codec_name), ['h264', 'aac']);
  assert.equal(a.streams[0].width + 'x' + a.streams[0].height, '320x180');
  assert.equal(+a.streams[0].nb_frames, 150);
  assert.ok(Math.abs(a.format.duration - 6) < 0.15, a.format.duration);

  // Track mới: dùng gói AAC có sẵn của một file khác.
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=880:d=6:r=48000', '-ac', '2', '-c:a', 'aac', '-f', 'adts', join(d, 'b.aac')]);
  const adts = readFileSync(join(d, 'b.aac'));
  const packets = [];
  for (let p = 0; p + 7 < adts.length; ) {
    const n = ((adts[p + 3] & 3) << 11) | (adts[p + 4] << 3) | (adts[p + 5] >> 5);
    packets.push(new Uint8Array(adts.subarray(p + 7, p + n)));
    p += n;
  }
  const src = new Blob([readFileSync(mp4)]);
  const dubbed = appendAudio(src, await readMovie(src), { packets, asc: [0x11, 0x90], rate: 48000, lang: 'vi' });
  const f = join(d, 'dub.mp4');
  writeFileSync(f, Buffer.from(await dubbed.arrayBuffer()));
  decodes(f);
  const b = probe(f);
  assert.deepEqual(b.streams.map((s) => [s.codec_name, s.disposition.default, s.tags?.language]), [['h264', 1, 'und'], ['aac', 1, 'vie'], ['aac', 0, 'und']]);
  assert.equal(b.streams[1].sample_rate, '48000');
  assert.equal(+b.streams[0].nb_frames, 150);
  assert.ok(Math.abs(b.format.duration - 6) < 0.15);
});
