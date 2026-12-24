// Gọi API của Gemini / OpenAI / Anthropic bằng key người dùng tự nhập.
import { modelOf } from './settings.js';

export class AiError extends Error {
  constructor(code, detail = '') {
    super(code);
    this.code = code; // 'noKey' | 'badKey' | 'quota' | 'reply' | 'http'
    this.detail = detail;
  }
}
const wait = (ms, signal) =>
  new Promise((res, rej) => {
    const id = setTimeout(res, ms);
    signal?.addEventListener('abort', () => (clearTimeout(id), rej(signal.reason)), { once: true });
  });

async function post(url, headers, body, { signal, tries = 5 } = {}) {
  for (let i = 0; ; i++) {
    let r;
    try {
      r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal, credentials: 'omit' });
    } catch (e) {
      if (signal?.aborted || i >= tries - 1) throw signal?.aborted ? e : new AiError('http', e.message);
      await wait(1000 * 2 ** i, signal);
      continue;
    }
    if (r.ok) return r.json();
    const text = await r.text();
    let msg = text;
    try {
      const j = JSON.parse(text);
      msg = (j.error || j[0]?.error)?.message || text;
    } catch {}
    msg = msg.slice(0, 200);
    if (r.status === 401 || r.status === 403 || /api key not valid/i.test(msg)) throw new AiError('badKey', msg);
    if ((r.status === 429 || r.status >= 500) && i < tries - 1) {
      // Gói miễn phí giới hạn số lượt mỗi phút → chờ rồi thử lại.
      const after = +r.headers.get('retry-after') || +(text.match(/retry(?:Delay"?:\s*"| in )([\d.]+)s/i) || [])[1] || 0;
      if (after <= 90) {
        await wait(after ? after * 1000 + 500 : 3000 * 2 ** i, signal);
        continue;
      }
    }
    throw new AiError(r.status === 429 ? 'quota' : 'http', `HTTP ${r.status} ${msg}`);
  }
}
function keyFor(s, name) {
  const k = (s.keys[name] || '').trim();
  if (!k) throw new AiError('noKey', name);
  return k;
}
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/';

/** Gửi một prompt, nhận về mảng chuỗi { "lines": [...] }. */
export async function askLines(provider, prompt, s, opt = {}) {
  const key = keyFor(s, provider);
  const model = modelOf(s, provider);
  let text;
  if (provider === 'gemini') {
    const r = await post(`${GEMINI}models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': key }, { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } }, opt);
    text = (r.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  } else if (provider === 'openai') {
    const r = await post('https://api.openai.com/v1/chat/completions', { authorization: 'Bearer ' + key }, { model, messages: [{ role: 'user', content: prompt }] }, opt);
    text = r.choices?.[0]?.message?.content;
  } else {
    const schema = { type: 'object', properties: { lines: { type: 'array', items: { type: 'string' } } }, required: ['lines'], additionalProperties: false };
    const r = await post(
      'https://api.anthropic.com/v1/messages',
      { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      { model, max_tokens: 16000, messages: [{ role: 'user', content: prompt }], output_config: { format: { type: 'json_schema', schema } } },
      opt
    );
    text = (r.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  }
  return parseLines(text);
}
export function parseLines(text = '') {
  try {
    const s = String(text);
    const j = JSON.parse(s.slice(s.search(/[[{]/), Math.max(s.lastIndexOf('}'), s.lastIndexOf(']')) + 1));
    const lines = Array.isArray(j) ? j : j.lines;
    if (Array.isArray(lines) && lines.every((x) => typeof x === 'string')) return lines;
  } catch {}
  throw new AiError('reply');
}

/** WAV hoặc PCM thô → { pcm: Int16Array, rate }. */
export function readPcm(u8, mime = '') {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let rate = +(mime.match(/rate=(\d+)/) || [])[1] || 24000;
  let from = 0;
  let to = u8.length;
  let ch = 1;
  if (u8.length > 44 && dv.getUint32(0) === 0x52494646) {
    for (let p = 12; p + 8 <= u8.length; ) {
      const id = dv.getUint32(p);
      const size = dv.getUint32(p + 4, true);
      if (id === 0x666d7420) {
        ch = dv.getUint16(p + 10, true);
        rate = dv.getUint32(p + 12, true);
        if (dv.getUint16(p + 22, true) !== 16) throw new AiError('reply', 'WAV');
      } else if (id === 0x64617461) {
        from = p + 8;
        to = Math.min(u8.length, from + size); // WAV phát trực tiếp có thể ghi kích thước 0xFFFFFFFF
        break;
      }
      p += 8 + size + (size & 1);
    }
  }
  const n = Math.floor((to - from) / 2 / ch);
  const pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) pcm[i] = dv.getInt16(from + i * 2 * ch, true);
  return { pcm, rate };
}

/** Giọng đọc Gemini. */
export async function speak(text, s, opt = {}) {
  const r = await post(
    GEMINI + 'interactions',
    { 'x-goog-api-key': keyFor(s, 'gemini') },
    {
      model: modelOf(s, 'tts'),
      input: [{ type: 'user_input', content: [{ type: 'text', text }] }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice: s.geminiVoice }] },
    },
    opt
  );
  const audio = (r.steps || []).flatMap((x) => x.content || []).filter((c) => c.type === 'audio' && c.data).pop();
  if (!audio) throw new AiError('reply', 'audio');
  return readPcm(Uint8Array.from(atob(audio.data), (c) => c.charCodeAt(0)), audio.mime_type);
}
