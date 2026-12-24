// Tab "Lồng tiếng" của popup: điều khiển phần lồng tiếng đang chạy trong trang (overlay.js).
import { t } from './lib/i18n.js';
import { getSettings, saveSettings, TARGETS, VOICES } from './lib/settings.js';
import { el } from './lib/ui.js';

const $ = (id) => document.getElementById(id);
const PROVIDERS = [['gemini', 'Google Gemini'], ['openai', 'OpenAI'], ['anthropic', 'Anthropic Claude']];

let tabId = 0;
let frameId = 0;
let state = null;
let settings = null;
let tried = false;
let notice = '';

// Gọi hàm của overlay.js trong trang. Chạy ngay trong cú bấm để trang được phép tải gói ngôn ngữ.
const call = (frames, name, ...args) =>
  chrome.scripting
    .executeScript({
      target: { tabId, ...(frames === 'all' ? { allFrames: true } : { frameIds: [frames] }) },
      injectImmediately: true,
      func: (n, a) => window.__vdOverlay?.[n]?.(...a) ?? null,
      args: [name, args],
    })
    .catch(() => []);

async function poll() {
  let res = await call('all', 'state');
  if (!res.some((r) => r.result) && !tried) {
    // Trang mở từ trước khi cài extension → chèn script rồi hỏi lại.
    tried = true;
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['overlay.js'] }).catch(() => {});
    res = await call('all', 'state');
  }
  const best = res.filter((r) => r.result?.area).sort((a, b) => b.result.on - a.result.on || b.result.area - a.result.area)[0];
  state = best?.result || null;
  if (best) frameId = best.frameId;
  paint();
  return state;
}

function paint() {
  const on = !!state?.on;
  const live = !!state?.live;
  $('stage').dataset.state = live ? 'live' : on ? 'busy' : 'idle';
  $('stageLabel').textContent = t(!state ? 'dubNoVideo' : state.drm ? 'dubDrm' : live ? (state.paused ? 'dubPaused' : 'dubLive') : on ? 'dubBusy' : 'dubReady');
  $('stageLine').textContent = live ? state.line || t('ovWaiting') : notice || state?.text || t(state ? 'dubReadyHint' : 'dubNoVideoHint');
  $('dubGo').textContent = t(on ? 'ovStop' : 'ovStart');
  $('dubGo').disabled = $('dubSave').disabled = !state || state.drm;
  $('tabDub').toggleAttribute('data-live', live);
}

const field = (label, control) => {
  const l = el('label', 'dfield');
  l.append(el('span', '', label), control);
  return l;
};
const select = (opts, value, onChange) => {
  const s = el('select');
  for (const [v, label] of opts) s.append(new Option(label, v));
  s.value = value;
  s.addEventListener('change', () => onChange(s.value));
  return s;
};

async function change(patch, restart = true) {
  settings = await saveSettings(patch);
  notice = '';
  if (state) await call(frameId, 'config', patch);
  if (restart && state?.on) await start();
  form();
}
const start = () => call(frameId, 'start', settings.target, settings.voice);

function hasVoice() {
  return speechSynthesis.getVoices().some((v) => v.lang.toLowerCase().split(/[-_]/)[0] === settings.target);
}

function form() {
  const box = $('dubForm');
  box.textContent = '';
  const ai = settings.voice === 'gemini';
  const duck = el('input');
  Object.assign(duck, { type: 'range', min: 0, max: 60, step: 5, value: settings.duck });
  duck.addEventListener('change', () => change({ duck: +duck.value }, false));
  const wide = field(t('setDuck'), duck);
  wide.classList.add('wide');
  box.append(
    field(t('exTarget'), select(TARGETS, settings.target, (target) => change({ target }))),
    field(t('setEngine'), select([['chrome', t('engChrome')], ...PROVIDERS.map(([id, name]) => [id, name])], settings.translator, (translator) => change({ translator }))),
    field(t('setLiveVoice'), select([['browser', t('dubVoiceFree')], ['gemini', 'Gemini']], settings.voice, (voice) => change({ voice }))),
    field(t('setGeminiVoice'), select(VOICES.map((v) => [v, v]), settings.geminiVoice, (geminiVoice) => change({ geminiVoice }, ai))),
    wide
  );
  const warn = $('dubWarn');
  warn.textContent = '';
  const needs = new Set([settings.translator !== 'chrome' && settings.translator, ai && 'gemini'].filter((k) => k && !settings.keys[k]));
  const link = () => {
    const a = el('button', 'link', t('dubAddKey'));
    a.addEventListener('click', () => chrome.runtime.openOptionsPage());
    return a;
  };
  if (needs.size) warn.append(t('dubNeedKey', { d: PROVIDERS.filter(([id]) => needs.has(id)).map(([, n]) => n).join(', ') }) + ' ', link());
  else if (!ai && speechSynthesis.getVoices().length && !hasVoice()) warn.append(t('ovNoVoice'));
  warn.hidden = !warn.childNodes.length;
  const note = $('dubSaveNote');
  note.textContent = t('dubSaveHint') + ' ';
  if (!settings.keys.gemini) note.append(link());
}

async function save() {
  if (!settings.keys.gemini) return (notice = t('dubNeedsKey')), paint();
  $('dubSave').disabled = true;
  notice = t('ovLooking');
  paint();
  const [r] = await call(frameId, 'save', settings.target);
  notice = r?.result || t('dubNoVideo');
  paint();
}

/** Dựng tab. Gọi lại khi đổi ngôn ngữ giao diện. */
export async function renderDub() {
  settings = await getSettings();
  notice = '';
  form();
  paint();
}

export async function initDub(tab) {
  tabId = tab.id;
  $('dubGo').addEventListener('click', async () => {
    notice = '';
    await (state?.on ? call(frameId, 'stop') : start());
    poll();
  });
  $('dubSave').addEventListener('click', save);
  speechSynthesis.addEventListener('voiceschanged', () => settings && form());
  await renderDub();
  setInterval(poll, 500);
  return poll();
}
