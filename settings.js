import { AiError, askLines, speak } from './lib/ai.js';
import { errText } from './lib/dubjob.js';
import { initI18n, langSelect, t } from './lib/i18n.js';
import { getSettings, MODELS, saveSettings, TARGETS, VOICES } from './lib/settings.js';
import { el } from './lib/ui.js';

const $ = (id) => document.getElementById(id);
const PROVIDERS = [
  ['gemini', 'Google Gemini', 'https://aistudio.google.com/apikey'],
  ['openai', 'OpenAI', 'https://platform.openai.com/api-keys'],
  ['anthropic', 'Anthropic Claude', 'https://platform.claude.com/settings/keys'],
];
let timer;
let queue = Promise.resolve();
function save(change) {
  // Nối tiếp để hai ô sửa gần nhau không ghi đè lên nhau.
  queue = queue.then(async () => {
    const s = await getSettings();
    await saveSettings(change(s));
    $('saved').textContent = t('setSaved');
    clearTimeout(timer);
    timer = setTimeout(() => ($('saved').textContent = ''), 1800);
  });
  return queue;
}

async function render() {
  const s = await getSettings();
  document.title = t('setTitle');
  const fill = (id, opts, value) => {
    $(id).textContent = '';
    for (const [v, label] of opts) $(id).append(new Option(label, v));
    $(id).value = value;
    $(id).onchange = () => save(() => ({ [id]: $(id).value }));
  };
  fill('target', TARGETS, s.target);
  fill('translator', [['chrome', t('engChrome')], ...PROVIDERS.map(([id, name]) => [id, t('engAi', { name })])], s.translator);
  fill('voice', [['browser', t('voiceBrowser')], ['gemini', t('voiceGemini')]], s.voice);
  fill('geminiVoice', VOICES.map((v) => [v, v]), s.geminiVoice);
  $('overlay').checked = s.overlay;
  $('overlay').onchange = () => save(() => ({ overlay: $('overlay').checked }));
  $('duck').value = s.duck;
  $('duck').onchange = () => save(() => ({ duck: +$('duck').value }));

  $('keys').textContent = '';
  for (const [id, name, url] of PROVIDERS) {
    const row = el('div', 'field');
    const label = el('label', '', name);
    label.htmlFor = 'key-' + id;
    const box = el('div', 'key');
    const input = el('input');
    Object.assign(input, { type: 'password', id: 'key-' + id, autocomplete: 'off', spellcheck: false, value: s.keys[id] || '', placeholder: t('keyPlaceholder') });
    input.onchange = () => save((x) => ({ keys: { ...x.keys, [id]: input.value.trim() } }));
    const check = el('button', '', t('keyCheck'));
    const res = el('div', 'res');
    res.setAttribute('role', 'status');
    check.onclick = async () => {
      check.disabled = true;
      res.className = 'res muted';
      res.textContent = t('keyChecking');
      try {
        await save((x) => ({ keys: { ...x.keys, [id]: input.value.trim() } }));
        const now = await getSettings();
        const [out] = await askLines(id, 'Translate to Vietnamese. Return JSON {"lines": ["..."]}. Input: ["Hello"]', now, { tries: 1 });
        if (!out) throw new AiError('reply');
        if (id === 'gemini') await speak('Xin chào', now, { tries: 1 });
        res.className = 'res ok';
        res.textContent = t(id === 'gemini' ? 'keyOkVoice' : 'keyOk');
      } catch (e) {
        res.className = 'res err';
        res.textContent = errText(e);
      }
      check.disabled = false;
    };
    box.append(input, check);
    const link = el('a', '', t('keyGet'));
    Object.assign(link, { href: url, target: '_blank', rel: 'noreferrer' });
    const model = el('div', 'res muted', t('keyModel', { m: id === 'gemini' ? `${MODELS.gemini}, ${MODELS.tts}` : MODELS[id] }) + ' ');
    model.append(link);
    row.append(label, box, model, res);
    $('keys').append(row);
  }
}

await initI18n();
$('tools').append(langSelect(render));
await render();
