import { pullTrack } from './lib/transfer.js';
import { muxRecording } from './lib/recmux.js';
import { formatSize, formatTime, safeName } from './lib/media.js';
import { convert } from './lib/subtitles.js';
import { getSubText, SubtitleError } from './lib/subfetch.js';
import { initI18n, t } from './lib/i18n.js';
import { el, extrasBlock, fieldLabel, modePicker, nameField, subsBlock, waitClick } from './lib/ui.js';
import { createExtras, errText } from './lib/dubjob.js';
import { getSettings } from './lib/settings.js';

const $ = (id) => document.getElementById(id);
const p = new URLSearchParams(location.search);
const tabId = +p.get('tab');
const frameId = +p.get('frame');
const REF = p.get('ref') || '';
const BASE = safeName(p.get('base') || 'video');

function log(msg, cls) {
  $('log').append(el('div', cls, msg));
}

async function call(method, args = []) {
  const [r] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    world: 'MAIN',
    func: (m, a) => (window.__vd && window.__vd[m] ? window.__vd[m](...a) : null),
    args: [method, args],
  });
  return r?.result;
}

function save(blob, filename) {
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    chrome.downloads.download({ url, filename, saveAs: false }, (id) => {
      setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(id);
    });
  });
}

// Đoán phần mở rộng giống inject.js (chỉ để hiển thị trước khi lưu).
function extOf(mime) {
  const type = mime.split(';')[0].trim();
  return /webm/.test(type) ? 'webm' : type === 'audio/mp4' ? 'm4a' : type === 'audio/mpeg' ? 'mp3' : /mp2t/.test(type) ? 'ts' : 'mp4';
}

async function loadStash() {
  const key = p.get('key');
  if (!key) return { inline: {}, subs: [] };
  const r = await chrome.storage.session.get(key);
  chrome.storage.session.remove(key);
  return { inline: r[key]?.inline || {}, subs: r[key]?.subs || [] };
}

const typeOf = (s) => s.mime.split(';')[0].trim();
const isAudio = (s) => typeOf(s).startsWith('audio');

const sizeOf = (list) => list.reduce((a, s) => a + s.bytes, 0);

// Các luồng của cùng một trình phát (1 hình + 1 tiếng) → một file. Trình phát nạp nhiều dữ liệu nhất là video chính;
// phần còn lại thường là quảng cáo (extra) nên không lưu trừ khi người dùng chọn.
function outputs(tracks) {
  const groups = new Map();
  for (const s of tracks) groups.set(s.ms, [...(groups.get(s.ms) || []), s]);
  return [...groups.values()]
    .sort((a, b) => sizeOf(b) - sizeOf(a))
    .flatMap((g, i) => {
      const ok = g.every((s) => /\/(mp4|webm)$/.test(typeOf(s)) && s.hasInit) && g.filter(isAudio).length <= 1 && g.filter((s) => !isAudio(s)).length <= 1;
      const extra = i > 0;
      const tag = extra ? '-' + (i + 1) : '';
      return ok ? [{ mux: true, extra, suffix: tag, tracks: g }] : g.map((s, k) => ({ mux: false, extra, suffix: g.length > 1 ? `${tag}.${isAudio(s) ? 'audio' : 'video'}${g.slice(0, k).some((x) => isAudio(x) === isAudio(s)) ? '-' + (k + 1) : ''}` : tag, tracks: [s] }));
    });
}

async function subText(s, inline) {
  if (s.vtt !== undefined) return s.vtt;
  const opt = { inline, tabId, frameId: s.frameId ?? frameId, ref: REF };
  if (!s.segs) return getSubText(s.url, opt);
  const text = (await Promise.all(s.segs.map((u) => getSubText(u, { ...opt, segment: true })))).join('\n\n');
  if (!text.includes('-->')) throw new SubtitleError('empty');
  return text;
}

(async () => {
  await initI18n();
  document.title = t('saverTitle');
  $('title').textContent = BASE;
  try {
    const st = await call('status');
    if (!st) throw new Error(t('noRecorder'));
    // Trang nạp trước nhiều video (Reels) → chỉ lấy luồng của video đã ghi.
    const all = st.sbs.filter((s) => s.chunks > 0);
    const own = all.filter((s) => s.own);
    const tracks = own.length ? own : all;
    if (!tracks.length) throw new Error(t('nothingRec'));
    const { inline, subs } = await loadStash();

    // ---- Form đặt tên ----
    const names = $('names');
    const outs = outputs(tracks);
    const others = el('details', 'more');
    others.append(el('summary', '', t('recOthers', { n: outs.filter((o) => o.extra).length })), el('div', 'hint', t('recOthersHint')));
    const fields = outs.map((o) => {
      const { suffix } = o;
      const audio = o.tracks.every(isAudio);
      const label = `${t(audio ? 'fAudioName' : 'fVideoName')} · ${formatSize(sizeOf(o.tracks))}`;
      const f = nameField(BASE + suffix, o.mux ? (audio ? 'm4a' : 'mp4') : extOf(o.tracks[0].mime));
      let pick = null;
      if (o.extra) {
        const l = el('label', 'subhead');
        pick = el('input');
        pick.type = 'checkbox';
        l.append(pick, document.createTextNode(label));
        others.append(l, f.el);
      } else names.append(fieldLabel(label), f.el);
      const r = { o, f, suffix, touched: false, wanted: () => !pick || pick.checked };
      f.input.addEventListener('input', () => (r.touched = true));
      return r;
    });
    if (outs.some((o) => o.extra)) names.append(others);
    // Đổi tên luồng video chính → các tên còn lại (chưa sửa tay) đổi theo.
    const lead = fields.find((r) => !r.o.extra && !r.o.tracks.every(isAudio)) || fields[0];
    const leadBase = () => {
      const v = lead.f.value();
      return lead.suffix && v.endsWith(lead.suffix) ? v.slice(0, -lead.suffix.length) : v;
    };
    let block = null;
    let mode = null;
    let more = null;
    if (subs.length) {
      block = subsBlock(
        subs.map((s) => ({ ...s, convertible: true })),
        BASE
      );
      mode = modePicker(['both', 'video'], (m) => block.el.classList.toggle('off', m === 'video'));
      $('modeBox').append(mode.el);
      $('subsBox').append(block.el, el('div', 'hint', t('nameHint')));
      more = extrasBlock({ settings: await getSettings(), canDub: outs[0].mux, preset: p.has('to') ? { dub: true, to: p.get('to') } : null });
      $('subsBox').append(more.el);
    }
    lead.f.input.addEventListener('input', () => {
      const b = leadBase();
      for (const r of fields) if (r !== lead && !r.touched) r.f.input.value = b + r.suffix;
      block?.picker.setBase(b);
    });
    $('form').hidden = false;
    $('status').textContent = '';
    lead.f.input.select();

    await new Promise((resolve) => ($('save').onclick = resolve));
    $('save').disabled = true;
    $('form').classList.add('off');

    // ---- Dịch phụ đề (trước, khi link còn hạn) ----
    const step = (msg, f) => {
      $('status').textContent = msg;
      $('bar').style.width = Math.round(f * 100) + '%';
    };
    const extras = createExtras({
      subs,
      extras: more?.value() || {},
      base: leadBase,
      fmt: block?.format(),
      textOf: (s) => subText(s, inline),
      save: async (blob, name) => {
        await save(blob, name);
        log(t('savedTo', { name, size: formatSize(blob.size) }), 'ok');
      },
      log,
      step,
      needClick: () => waitClick($('names').parentElement.parentElement, t('packButton')),
    });
    const guard = async (job) => {
      try {
        await job();
      } catch (e) {
        console.warn(e);
        log(t('extraErr', { msg: errText(e) }), 'err');
      }
    };
    await guard(() => extras.prepare());

    // ---- Chuyển & lưu ----
    const chosen = fields.filter((r) => r.wanted());
    const total = sizeOf(chosen.flatMap((r) => r.o.tracks));
    let before = 0;
    let toDub = null;
    const files = [];
    const store = async (blob, name, kind) => {
      await save(blob, name);
      files.push({ name, kind });
      log(t('savedTo', { name, size: formatSize(blob.size) }), 'ok');
    };
    for (const { o, f } of chosen) {
      const pulled = [];
      for (const s of o.tracks) {
        const res = await pullTrack(call, s.id, (done) => {
          $('bar').style.width = Math.round(((before + done) / total) * 100) + '%';
          $('status').textContent = `${t('recReading')} ${formatSize(before + done)} / ${formatSize(total)}`;
        });
        before += s.bytes;
        if (res) pulled.push(res);
      }
      if (o.mux && pulled.length) {
        try {
          const streams = [];
          for (const { blob, info } of pulled) streams.push({ data: new Uint8Array(await blob.arrayBuffer()), chunks: info.chunks });
          const out = await muxRecording(streams, (k) => step(t('recJoining'), k));
          const video = out.kinds.includes('video');
          const file = new Blob(out.parts, { type: video ? 'video/mp4' : 'audio/mp4' });
          await store(file, `${f.value()}.${video ? 'mp4' : 'm4a'}`, 'merged');
          if (video && !o.extra) toDub = { file, start: out.start };
          // Nói rõ đoạn nào bị thiếu thay vì để người dùng tự phát hiện.
          const gaps = [...out.gaps];
          if (!o.extra && st.video && isFinite(st.video.d) && st.video.d - out.end > 3) gaps.push([out.end, st.video.d]);
          if (gaps.length) log(t('recGaps', { list: gaps.map(([a, b]) => `${formatTime(a)}–${formatTime(b)}`).join(', ') }), 'err');
          if (!out.kinds.includes('audio')) log(t('noAudioTrack'), 'err');
          if (/^(vp0|av01)/.test(out.codec)) log(t('recCodec'));
          continue;
        } catch (e) {
          console.warn('mux', e);
          log(t('muxFail'), 'err');
        }
      }
      for (const res of pulled) {
        const suffix = pulled.length > 1 ? '.' + res.info.kind : '';
        await store(res.blob, `${f.value()}${suffix}.${res.info.ext}`, res.info.kind);
        if (!res.info.hasInit) log(t('noInit'), 'err');
      }
    }
    if (toDub) await guard(() => extras.dub(toDub.file, toDub.start));
    if (block && mode.value() !== 'video') {
      const fmt = block.format();
      for (const { sub, name } of block.picker.selected()) {
        try {
          const out = convert(await subText(sub, inline), fmt);
          await save(new Blob([out], { type: fmt === 'srt' ? 'application/x-subrip' : 'text/vtt' }), `${name}.${fmt}`);
          log(t('savedTo', { name: `${name}.${fmt}`, size: formatSize(out.length) }), 'ok');
        } catch (e) {
          log(t('subErr', { msg: e instanceof SubtitleError ? t('sub_' + e.code, { d: e.detail }) : e.message }), 'err');
        }
      }
    }
    $('bar').style.width = '100%';
    $('status').textContent = t('done');
    const v = files.find((x) => x.kind === 'video');
    const a = files.find((x) => x.kind === 'audio');
    if (v && a && files.length === 2) {
      log(t('ffmpegMerge'));
      log(`cd ~/Downloads && ffmpeg -i "${v.name}" -i "${a.name}" -c copy "${leadBase()}.mp4"`);
    }
  } catch (e) {
    log('✖ ' + e.message, 'err');
    $('status').textContent = t('errStatus');
  }
})();
