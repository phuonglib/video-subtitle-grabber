// Cài đặt dịch / lồng tiếng. API key chỉ nằm trong chrome.storage.local của máy này;
// background.js chặn content script đọc vùng nhớ đó.
export const MODELS = { gemini: 'gemini-3.8-flash', openai: 'gpt-6-luna', anthropic: 'claude-haiku-5-5', tts: 'gemini-3.8-flash-tts' };
export const VOICES = ['Kore', 'Aoede', 'Leda', 'Zephyr', 'Puck', 'Charon', 'Orus', 'Fenrir'];
export const TARGETS = [
  ['vi', 'Tiếng Việt'], ['en', 'English'], ['zh', '中文'], ['ja', '日本語'], ['ko', '한국어'], ['fr', 'Français'], ['de', 'Deutsch'],
  ['es', 'Español'], ['pt', 'Português'], ['it', 'Italiano'], ['ru', 'Русский'], ['th', 'ไทย'], ['id', 'Bahasa Indonesia'], ['hi', 'हिन्दी'], ['ar', 'العربية'],
];
export const DEFAULTS = { overlay: true, target: 'vi', translator: 'chrome', voice: 'browser', geminiVoice: 'Kore', duck: 15, keys: {}, models: {} };

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULTS, ...settings, keys: { ...settings?.keys }, models: { ...settings?.models } };
}
export async function saveSettings(patch) {
  const next = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}
export const modelOf = (s, name) => s.models[name] || MODELS[name];
/** Mã mà bộ dịch của Chrome hiểu: các tiếng Hoa viết chữ Hán dùng gói tiếng Trung. */
const CHROME_LANG = { nan: 'zh', yue: 'zh', cmn: 'zh', hak: 'zh', wuu: 'zh', lzh: 'zh', nb: 'no', nn: 'no' };
export const chromeLang = (l) => CHROME_LANG[baseLang(l)] || l;
/** 'vi-VN' → 'vi' */
export const baseLang = (l) => (l || '').toLowerCase().split(/[-_]/)[0];
