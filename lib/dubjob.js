// Các bước tạo video lồng tiếng: phụ đề → câu → dịch → giọng đọc → trộn vào MP4.
import { AiError, speak } from './ai.js';
import { plain, schedule, sentences, stretch, trim } from './dub.js';
import { dubMovie, readMovie } from './dubmux.js';
import { muxMp4, MuxError } from './mux.js';
import { t } from './i18n.js';
import { SubtitleError } from './subfetch.js';
import { dedupe, parseCues, toSrt, toVtt } from './subtitles.js';
import { detectLang, translateCues, translateLines, TranslateError } from './translate.js';
import { baseLang, getSettings } from './settings.js';

/** Phụ đề tốt nhất để dịch sang `to`: có sẵn ngôn ngữ đó → tiếng Anh → cái đầu tiên. */
export function pickSource(subs, to) {
  const has = (l) => subs.find((s) => baseLang(s.lang || s.LANGUAGE) === baseLang(l));
  return has(to) || has('en') || subs[0] || null;
}

/**
 * blob: video; vtt: nội dung phụ đề gốc. onStep(tên bước, tỉ lệ 0–1).
 * shift: true khi mốc thời gian của phụ đề là của trình phát (bản ghi), không phải của file.
 */
export async function dubVideo(blob, { vtt, lang, to, settings, signal, onStep, onDownload, start = 0 }) {
  onStep?.('read', 0);
  const head = new Uint8Array(await blob.slice(0, 189).arrayBuffer());
  let movie = head[0] === 0x47 ? null : await readMovie(blob);
  if (!movie || movie.fragmented) {
    const out = muxMp4([{ data: new Uint8Array(await blob.arrayBuffer()) }]);
    blob = new Blob(out.parts, { type: 'video/mp4' });
    movie = await readMovie(blob);
  }
  const segs = sentences(dedupe(parseCues(vtt)))
    .map((s) => ({ ...s, start: s.start - start, end: s.end - start }))
    .filter((s) => s.start >= 0 && (!movie.duration || s.start < movie.duration));
  if (!segs.length) throw new TranslateError('noSubs');
  const from = await detectLang(segs.slice(0, 40).map((s) => s.text), lang);
  const texts = await translateLines(segs.map((s) => s.text), { from, to, settings, signal, onDownload, onProgress: (p) => onStep?.('translate', p) });

  const clips = [];
  let next = 0;
  let done = 0;
  const stop = new AbortController();
  const sig = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
  const worker = async () => {
    while (next < segs.length) {
      const i = next++;
      if (/[\p{L}\p{N}]/u.test(texts[i] || '')) {
        const { pcm, rate } = await speak(texts[i], settings, { signal: sig, tries: 8 });
        clips[i] = { start: segs[i].start, pcm: trim(pcm, rate), rate };
      }
      onStep?.('voice', ++done / segs.length);
    }
  };
  try {
    await Promise.all(Array.from({ length: 3 }, worker));
  } catch (e) {
    stop.abort();
    throw e;
  }
  const voiced = clips.filter((c) => c?.pcm.length);
  if (!voiced.length) throw new AiError('reply', 'audio');
  const plan = schedule(voiced.map((c) => ({ start: c.start, dur: c.pcm.length / c.rate })), movie.duration || Infinity);
  const ready = voiced.map((c, i) => ({ start: plan[i].start, rate: c.rate, pcm: stretch(c.pcm, plan[i].rate, c.rate) }));
  return dubMovie(blob, movie, ready, { duck: settings.duck / 100, lang: to, signal, onProgress: (p) => onStep?.('mix', p) });
}

/**
 * Dịch phụ đề và lồng tiếng cho một lần tải. Gọi prepare() ngay sau khi người dùng bấm (Chrome chỉ cho tải
 * gói ngôn ngữ lúc đó, và link phụ đề hay hết hạn), rồi dub(blob) khi đã có video.
 * opt: { subs, extras: { translate, dub, to }, base(), fmt, textOf(sub), save(blob, tên), log(chữ, lớp), step(chữ, tỉ lệ), needClick(), signal }
 */
export function createExtras(opt) {
  const { subs, extras, textOf, save, log, step, signal } = opt;
  const { to } = extras;
  let ready = null; // { vtt, lang }
  return {
    async prepare() {
      if (!extras.translate && !extras.dub) return;
      const settings = await getSettings();
      if (extras.dub && !settings.keys.gemini) throw new AiError('noKey', 'gemini');
      const sub = pickSource(subs, to);
      if (!sub) throw new TranslateError('noSubs');
      const vtt = await textOf(sub);
      const cues = dedupe(parseCues(vtt));
      if (!cues.length) throw new TranslateError('noSubs');
      const from = await detectLang(cues.slice(0, 60).map((c) => plain(c.text)), sub.lang || sub.LANGUAGE);
      if (from === baseLang(to)) return void (ready = { vtt, lang: to });
      const run = () =>
        translateCues(cues, {
          from, to, settings, signal,
          onDownload: (p) => step(t('stepPack', { p: Math.round(p * 100) }), p),
          onProgress: (p) => step(t('stepTranslate', { p: Math.round(p * 100) }), p),
        });
      let out;
      try {
        out = await run();
      } catch (e) {
        if (e.code !== 'gesture' || !opt.needClick) throw e;
        await opt.needClick();
        out = await run();
      }
      ready = { vtt: toVtt(out), lang: to };
      if (extras.translate) {
        const fmt = opt.fmt || 'srt';
        await save(new Blob([fmt === 'srt' ? toSrt(out) : ready.vtt], { type: fmt === 'srt' ? 'application/x-subrip' : 'text/vtt' }), `${opt.base()}.${to}.${fmt}`);
      }
    },
    /** Trả về true nếu đã lưu bản lồng tiếng. */
    async dub(blob, start = 0) {
      if (!extras.dub || !ready) return false;
      const settings = await getSettings();
      const label = { read: 'stepRead', translate: 'stepTranslate', voice: 'stepVoice', mix: 'stepMix' };
      const out = await dubVideo(blob, { ...ready, to, settings, signal, start, onStep: (s, p) => step(t(label[s], { p: Math.round(p * 100) }), p) });
      await save(out, `${opt.base()}.${to}-dub.mp4`);
      log(t('dubDone'), 'ok');
      return true;
    },
  };
}

export function errText(e) {
  if (e instanceof AiError) return t('ai_' + e.code, { d: e.detail });
  if (e instanceof TranslateError) return t('tr_' + e.code, { d: e.detail });
  if (e instanceof SubtitleError) return t('sub_' + e.code, { d: e.detail });
  if (e instanceof MuxError) return t('dubFormat', { d: e.message });
  return e?.message || String(e);
}
