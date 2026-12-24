// Trang tự tải file: khi máy chủ từ chối trình tải của Chrome, hoặc khi cần dịch phụ đề / lồng tiếng.
// ?src&name&ref  → tải một file.   ?key → công việc do popup hoặc nút trên video gửi qua storage.session:
// { media: { url, name } | null, ref, tab, base, subs, save: [{ sub, name, fmt }], fmt, extras, inline }
import { fetchFile, saveBlob } from './lib/fetchfile.js';
import { formatSize } from './lib/media.js';
import { initI18n, t } from './lib/i18n.js';
import { convert } from './lib/subtitles.js';
import { getSubText, SubtitleError } from './lib/subfetch.js';
import { createExtras, errText } from './lib/dubjob.js';
import { el, waitClick } from './lib/ui.js';

const $ = (id) => document.getElementById(id);
const p = new URLSearchParams(location.search);
const ctl = new AbortController();
const { signal } = ctl;
const log = (msg, cls = 'ok') => $('log').append(el('div', cls, msg));
const step = (msg, f) => {
  $('status').textContent = msg;
  $('bar').style.width = Math.round(f * 100) + '%';
};
const save = async (blob, name) => {
  await saveBlob(blob, name);
  log(t('savedTo', { name, size: formatSize(blob.size) }));
};

async function loadJob() {
  const key = p.get('key');
  if (!key) return { media: { url: p.get('src'), name: p.get('name') || 'video.mp4' }, ref: p.get('ref') || '', subs: [], save: [], extras: {} };
  const r = await chrome.storage.session.get(key);
  if (!r[key]) throw new Error(t('jobGone'));
  // Giữ lại để bấm F5 vẫn chạy được; trình duyệt tự xóa khi đóng.
  return r[key];
}

(async () => {
  await initI18n();
  $('stop').onclick = () => ctl.abort();
  let failed = 0;
  const guard = async (job) => {
    try {
      await job();
    } catch (e) {
      if (signal.aborted) throw e;
      console.warn(e);
      failed++;
      log(t('error', { msg: errText(e) }), 'err');
    }
  };
  try {
    const job = await loadJob();
    const title = job.media?.name || job.base;
    document.title = title;
    $('title').textContent = title;
    const textOf = async (s) => {
      if (s.vtt !== undefined) return s.vtt;
      const opt = { inline: job.inline || {}, tabId: job.tab, frameId: s.frameId, ref: job.ref, signal };
      if (!s.segs) return getSubText(s.url, opt);
      const text = (await Promise.all(s.segs.map((u) => getSubText(u, { ...opt, segment: true })))).join('\n\n');
      if (!text.includes('-->')) throw new SubtitleError('empty');
      return text;
    };
    const extras = createExtras({ subs: job.subs, extras: job.extras, base: () => job.base, fmt: job.fmt, textOf, save, log, step, signal, needClick: () => waitClick($('ask'), t('packButton')) });
    for (const s of job.save) await guard(async () => save(new Blob([convert(await textOf(s.sub), s.fmt)], { type: 'text/plain' }), `${s.name}.${s.fmt}`));
    await guard(() => extras.prepare());
    if (job.media) {
      const blob = await fetchFile(job.media.url, job.ref, {
        signal,
        onProgress: (got, total) => step(`${formatSize(got)}${total ? ' / ' + formatSize(total) : ''}`, total ? got / total : 0.5),
      });
      await save(blob, job.media.name);
      await guard(() => extras.dub(blob));
    }
    step(t(failed ? 'errStatus' : 'done'), 1);
  } catch (e) {
    $('status').textContent = signal.aborted ? t('stoppedLog') : t('error', { msg: errText(e) });
  }
  $('stop').disabled = true;
})();
