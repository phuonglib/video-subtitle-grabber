import assert from 'assert';
import fs from 'fs';
const { muxMp4, MuxError } = await import('../lib/mux.js');
const load = (n) => new Uint8Array(fs.readFileSync(new URL(`./fixtures/${n}.mp4`, import.meta.url)));

function boxes(u8, a = 0, b = u8.length) {
  const dv = new DataView(u8.buffer, u8.byteOffset);
  const out = [];
  while (a < b) {
    const n = dv.getUint32(a);
    out.push({ type: Buffer.from(u8.subarray(a + 4, a + 8)).toString('latin1'), a, body: a + 8, b: a + n });
    a += n;
  }
  return out;
}
const flat = (r) => new Uint8Array(Buffer.concat(r.parts));
const near = (a, b, eps = 0.15) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

// Tách file thành init + từng đoạn moof+mdat, như player nạp vào SourceBuffer.
function split(u8) {
  const list = boxes(u8);
  const first = list.findIndex((x) => x.type === 'moof');
  const segs = [];
  for (let i = first; i < list.length; i++) if (list[i].type === 'moof') segs.push(u8.subarray(list[i].a, list[i + 1].b));
  return { init: u8.subarray(0, list[first].a), segs };
}
const stream = (...chunks) => ({ data: new Uint8Array(Buffer.concat(chunks)), chunks: chunks.map((c) => [c.length, 0]) });
const V = split(load('video'));
const A = split(load('audio'));

// 1) Hình + tiếng → một file có 2 track, kích thước khớp, không hở.
const full = muxMp4([stream(V.init, ...V.segs), stream(A.init, ...A.segs)]);
const file = flat(full);
assert.equal(file.length, full.size);
assert.deepEqual(boxes(file).map((x) => x.type), ['ftyp', 'moov', 'mdat']);
const moov = boxes(file)[1];
assert.equal(boxes(file, moov.body, moov.b).filter((x) => x.type === 'trak').length, 2);
assert.deepEqual(full.kinds, ['video', 'audio']);
assert.deepEqual(full.gaps, []);
near(full.end, 6, 0.3);

// 2) Player nạp lại đoạn đã có (tua, ghi lại) → không nhân đôi.
const again = muxMp4([stream(V.init, ...V.segs, V.init, V.segs[0], V.segs[1]), stream(A.init, ...A.segs, ...A.segs)]);
assert.equal(again.size, full.size);

// 3) Thiếu đoạn đầu / đoạn giữa → báo đúng khoảng thiếu, file vẫn ghép được.
const head = muxMp4([stream(V.init, ...V.segs.slice(1)), stream(A.init, ...A.segs.slice(1))]);
near(head.gaps[0][0], 0);
near(head.gaps[0][1], 2);
const mid = muxMp4([stream(V.init, V.segs[0], V.segs[2])]);
near(mid.gaps[0][0], 2);
near(mid.gaps[0][1], 4);

// 4) Một lần append bị cắt giữa chừng → bỏ phần hỏng, đọc tiếp từ lần append sau.
const cut = muxMp4([stream(V.init, V.segs[0].subarray(0, V.segs[0].length - 40), V.segs[1], V.segs[2])]);
near(cut.end, 6);

// 5) timestampOffset của SourceBuffer được tính vào thời gian.
const off = stream(V.init, V.segs[0]);
off.chunks[1][1] = 100;
near(muxMp4([off]).start - muxMp4([stream(V.init, V.segs[0])]).start, 100, 0.01);

// 6) Dữ liệu không ghép được → MuxError để nơi gọi lưu file riêng.
assert.throws(() => muxMp4([{ data: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0]) }]), MuxError);
assert.throws(() => muxMp4([stream(V.init, ...V.segs), stream(V.init, ...V.segs)]), MuxError);
console.log('MUX OK');
