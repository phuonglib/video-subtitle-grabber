// Nút Grabber trên mỗi video: bấm logo để tải, bấm nút giọng nói để nghe lồng tiếng.
// Chạy trong isolated world; mọi việc cần key hoặc mạng đều nhờ background.js.
(() => {
  const alive = () => !!chrome.runtime?.id;
  // Bản cũ còn sót lại sau khi extension được tải lại thì không dùng được nữa → thay bằng bản này.
  if (window.__vdOverlay?.alive?.()) return;
  window.__vdOverlay = { alive };
  const MIN_W = 200;
  const MIN_H = 110;
  const TOP = window === window.top;
  if (!TOP && (innerWidth < MIN_W || innerHeight < MIN_H)) return;

  let cfg = null;
  const S = (k) => cfg?.strings[k] || '';
  async function ask(action, data) {
    if (!alive()) throw new Error(S('ovReload'));
    const send = () => chrome.runtime.sendMessage({ type: 'overlay', do: action, ...data });
    // Service worker có thể bị Chrome tắt giữa chừng → gọi lại một lần.
    const r = await send().catch(() => (alive() ? send() : null));
    if (!r) throw new Error(S('ovReload'));
    if (r.error) throw new Error(r.error);
    return r.value;
  }

  // ---------- Bộ dịch của Chrome (chỉ có ở trang ngoài cùng) ----------
  const translators = new Map();
  async function chromeTranslate(lines, from, to, onPack) {
    if (typeof Translator === 'undefined') throw { code: 'noChrome' };
    const k = from + '>' + to;
    if (!translators.has(k)) {
      const job = (async () => {
        const pair = { sourceLanguage: from, targetLanguage: to };
        const state = await Translator.availability(pair);
        if (state === 'unavailable') throw { code: 'pair' };
        if (state !== 'available') onPack?.(0);
        return Translator.create({ ...pair, monitor: (m) => m.addEventListener('downloadprogress', (e) => onPack?.(e.loaded)) });
      })();
      translators.set(k, job);
      job.catch(() => translators.delete(k));
    }
    try {
      const tr = await translators.get(k);
      const out = [];
      for (const l of lines) out.push(await tr.translate(l));
      return out;
    } catch (e) {
      throw e.code && !e.name ? e : e.name === 'NotAllowedError' ? { code: 'gesture' } : { code: 'failed', detail: `${e.name}: ${e.message}` };
    }
  }
  if (TOP)
    chrome.runtime.onMessage.addListener((m, _s, reply) => {
      if (m?.type !== 'vdTranslate') return;
      chromeTranslate(m.lines, m.from, m.to).then((lines) => reply({ lines }), (error) => reply({ error }));
      return true;
    });

  // ---------- Phụ đề đang nạp trong trình phát ----------
  const stamp = (s) => new Date(Math.max(0, s) * 1000).toISOString().slice(11, 23);
  async function ownSubs(v) {
    const tracks = [...v.textTracks].filter((x) => ['subtitles', 'captions'].includes(x.kind));
    let wait = false;
    for (const x of tracks) if (x.mode === 'disabled') (x.mode = 'hidden'), (wait = true);
    if (wait) await new Promise((r) => setTimeout(r, 900));
    return tracks
      .filter((x) => x.cues?.length)
      .map((x) => {
        const cues = [...x.cues].filter((c) => typeof c.text === 'string');
        const end = Math.max(0, ...cues.map((c) => c.endTime));
        return { label: x.label, lang: x.language, partial: isFinite(v.duration) && end < v.duration * 0.8, vtt: 'WEBVTT\n\n' + cues.map((c) => `${stamp(c.startTime)} --> ${stamp(c.endTime)}\n${c.text}\n`).join('\n') };
      });
  }

  // ---------- Lồng tiếng khi xem ----------
  class Dub {
    constructor(v, to, voice, say) {
      Object.assign(this, { v, to, voice, say, segs: [], lines: [], audio: new Map(), at: -1, busy: null, volume: v.volume, stopped: false });
    }
    async start() {
      if (this.voice === 'browser') {
        // Danh sách giọng nạp chậm ở lần gọi đầu.
        for (let i = 0; i < 10 && !speechSynthesis.getVoices().length; i++) await new Promise((r) => setTimeout(r, 100));
        const all = speechSynthesis.getVoices().filter((x) => x.lang.toLowerCase().replace('_', '-').split('-')[0] === this.to);
        this.speaker = all.find((x) => x.default) || all.find((x) => x.localService) || all[0];
        if (!this.speaker) throw new Error(S('ovNoVoice'));
      } else this.ctx = new AudioContext();
      const r = await ask('lines', { subs: await ownSubs(this.v), to: this.to, duration: isFinite(this.v.duration) ? this.v.duration : 0 });
      if (this.stopped) return;
      Object.assign(this, { segs: r.segs, from: r.from, translator: r.translator });
      await this.fill(this.index());
      if (this.stopped) return;
      this.onSeek = () => this.reset();
      this.onPause = () => this.reset();
      this.onEnd = () => this.stop();
      this.v.addEventListener('seeking', this.onSeek);
      this.v.addEventListener('pause', this.onPause);
      this.v.addEventListener('emptied', this.onEnd);
      this.timer = setInterval(() => this.tick(), 100);
      this.say(S('ovSpeaking'));
    }
    /** Câu ứng với thời điểm hiện tại (câu cuối đã bắt đầu). */
    index() {
      const t = this.v.currentTime;
      let i = this.segs.findIndex((s) => s.start > t);
      i = (i < 0 ? this.segs.length : i) - 1;
      return i;
    }
    /** Dịch trước một nhóm câu kể từ câu i. */
    async fill(i) {
      const size = this.translator === 'chrome' || this.translator === 'none' ? 8 : 30;
      const ids = [];
      for (let k = Math.max(0, i); k < this.segs.length && ids.length < size; k++) if (this.lines[k] === undefined) ids.push(k);
      if (!ids.length || this.filling) return this.filling;
      const lines = ids.map((k) => this.segs[k].text);
      const job = async () => {
        if (this.translator === 'none') return lines;
        const pair = { lines, from: this.from, to: this.to };
        if (this.translator !== 'chrome') return ask('translate', pair);
        if (!TOP) return ask('relay', pair);
        return chromeTranslate(lines, this.from, this.to, (p) => this.timer || this.stopped || this.say(S('stepPack').replace('{p}', Math.round(p * 100)), true)).catch((e) => ask('trError', { ...e, from: this.from, to: this.to }));
      };
      this.filling = job()
        .then((out) => ids.forEach((k, j) => (this.lines[k] = out[j] || '')))
        .finally(() => (this.filling = null));
      return this.filling;
    }
    room(i) {
      const next = this.segs[i + 1]?.start ?? this.segs[i].end + 3;
      return Math.max(0.5, next - this.segs[i].start) / (this.v.playbackRate || 1);
    }
    loadVoice(i) {
      if (!this.lines[i]?.trim() || this.audio.has(i)) return this.audio.get(i);
      const job = ask('voice', { text: this.lines[i], room: this.room(i) }).then(({ data, rate }) => {
        const u8 = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const pcm = new Int16Array(u8.buffer);
        const buf = this.ctx.createBuffer(1, pcm.length, rate);
        const ch = buf.getChannelData(0);
        for (let k = 0; k < pcm.length; k++) ch[k] = pcm[k] / 32768;
        return buf;
      });
      job.catch((e) => this.stop(e.message));
      this.audio.set(i, job);
      return job;
    }
    tick() {
      if (!alive() || !this.v.isConnected) return this.stop();
      const i = this.index();
      if (this.lines[Math.max(0, i) + 4] === undefined) this.fill(i).catch((e) => this.stop(e.message));
      if (this.voice === 'gemini') for (let k = Math.max(0, i); k < Math.min(this.segs.length, i + 4); k++) this.loadVoice(k);
      if (this.v.paused || this.v.seeking) return;
      this.duck(!!this.busy || (this.segs[i + 1]?.start ?? 1e9) - this.v.currentTime < 0.8 * this.v.playbackRate);
      if (i < 0 || i === this.at) return;
      const late = this.v.currentTime - this.segs[i].start;
      if (this.busy && late < 1.5) return; // đợi câu trước đọc nốt
      if (this.lines[i] === undefined) return;
      if (late > Math.max(2.5, (this.segs[i].end - this.segs[i].start) * 0.5)) {
        this.at = i; // quá muộn (vừa tua tới giữa câu) → chờ câu sau
        return;
      }
      if (this.voice === 'gemini' && !this.ready?.has(i)) {
        this.ready ||= new Set();
        this.loadVoice(i)?.then(() => this.ready.add(i), () => {});
        if (this.lines[i].trim()) return;
      }
      this.at = i;
      this.speak(i);
    }
    speak(i) {
      this.hush();
      const text = this.lines[i];
      if (!/[\p{L}\p{N}]/u.test(text)) return;
      const token = (this.busy = {});
      const done = () => this.busy === token && (this.busy = null);
      if (this.voice === 'gemini') {
        this.audio.get(i).then((buf) => {
          if (this.busy !== token) return;
          this.src = this.ctx.createBufferSource();
          this.src.buffer = buf;
          this.src.connect(this.ctx.destination);
          this.src.onended = done;
          this.src.start();
        });
        return;
      }
      const u = (this.utter = new SpeechSynthesisUtterance(text));
      u.voice = this.speaker;
      u.lang = this.speaker.lang;
      const perSec = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(text) ? 5 : 14;
      u.rate = Math.min(1.8, Math.max(1, text.length / perSec / this.room(i)));
      u.onend = u.onerror = done;
      speechSynthesis.speak(u);
    }
    hush() {
      if (this.voice === 'browser') speechSynthesis.cancel();
      try {
        this.src?.stop();
      } catch {}
      this.src = null;
      this.busy = null;
    }
    duck(on) {
      const want = on ? this.volume * (cfg.duck / 100) : this.volume;
      if (!on && Math.abs(this.v.volume - (this.set ?? this.volume)) > 0.01) this.volume = this.v.volume; // người dùng tự chỉnh âm lượng
      else if (this.v.volume !== want) this.v.volume = want;
      this.set = this.v.volume;
    }
    reset() {
      this.hush();
      this.at = -1;
      this.duck(false);
    }
    stop(msg = '') {
      if (this.stopped) return;
      this.stopped = true;
      clearInterval(this.timer);
      if (this.onSeek) {
        this.v.removeEventListener('seeking', this.onSeek);
        this.v.removeEventListener('pause', this.onPause);
        this.v.removeEventListener('emptied', this.onEnd);
        this.reset();
      }
      this.ctx?.close();
      this.onStop?.(msg);
    }
  }

  // ---------- Giao diện ----------
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .w { position: fixed; z-index: 1; font: 13px/1.4 "Google Sans", system-ui, -apple-system, "Segoe UI", sans-serif; color: #f0f1f3; opacity: .72; transition: opacity .15s; }
    .w:hover, .w:focus-within, .w[data-open], .w[data-on] { opacity: 1; z-index: 2; }
    .bar { display: flex; gap: 2px; width: max-content; padding: 3px; background: #0a0b0f; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,.35); }
    button { all: unset; box-sizing: border-box; cursor: pointer; border-radius: 7px; }
    button:focus-visible, select:focus-visible { outline: 2px solid #c4f542; outline-offset: 1px; }
    .i { display: grid; place-items: center; width: 32px; height: 32px; }
    .i:hover { background: #2a2e38; }
    .i[aria-busy=true] { opacity: .5; pointer-events: none; }
    .get { background: #c4f542; color: #0a0b0f; }
    .get:hover { background: #d6ff66; }
    .w[data-on] .mic { color: #c4f542; }
    .p { margin-top: 6px; width: 264px; padding: 14px; background: #0a0b0f; border: 1px solid #2a2e38; border-radius: 12px; box-shadow: 0 8px 28px rgba(0,0,0,.45); display: grid; gap: 10px; }
    .p[hidden], .m[hidden] { display: none; }
    label { display: grid; gap: 4px; color: #b0b4bd; font-size: 12px; }
    select { font: inherit; font-size: 13px; color: #f0f1f3; background: #16181f; border: 1px solid #2a2e38; border-radius: 8px; padding: 7px 8px; width: 100%; }
    .b { text-align: center; padding: 9px 10px; font-weight: 600; background: #22252e; }
    .b:hover { background: #2d313c; }
    .b.go { background: #c4f542; color: #0a0b0f; }
    .b.go:hover { background: #d6ff66; }
    .l { color: #b0b4bd; font-size: 12px; justify-self: start; text-decoration: underline; }
    .m { margin-top: 6px; max-width: 264px; width: max-content; padding: 8px 11px; background: #0a0b0f; border: 1px solid #2a2e38; border-radius: 9px; }
    .r b { font-weight: 600; font-size: 14px; }
    .r p { margin: 0; color: #b0b4bd; font-size: 12.5px; line-height: 1.45; }
    .r .t { height: 5px; border-radius: 3px; background: #2a2e38; overflow: hidden; }
    .r .t i { display: block; height: 100%; width: 0; background: #c4f542; }
    @media (prefers-reduced-motion: reduce) { .w { transition: none; } }`;
  const LOGO = '<svg viewBox="14 14 100 100" width="24" height="24" aria-hidden="true"><path d="M38 33H90L64 67Z" fill="#0a0b0f" stroke="#0a0b0f" stroke-width="15" stroke-linejoin="round"/><rect x="27" y="88" width="48" height="14" rx="7" fill="#0a0b0f"/><rect x="83" y="88" width="18" height="14" rx="7" fill="#0a0b0f"/></svg>'; // icons/logo.svg, bỏ nền
  const MIC = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-4 4v-4H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="M19 8a5 5 0 0 1 0 6M21.5 5.5a9 9 0 0 1 0 11"/></svg>';
  // Trang có thể bật Trusted Types → dựng SVG bằng DOMParser thay vì innerHTML.
  const svg = (code) => document.importNode(new DOMParser().parseFromString(code.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '), 'image/svg+xml').documentElement, true);
  const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };

  let host = null;
  let root = null;
  function mount() {
    if (!host) {
      host = document.createElement('div');
      host.style.cssText = 'all:initial;position:fixed;inset:0 auto auto 0;width:0;height:0;z-index:2147483646';
      root = host.attachShadow({ mode: 'closed' });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      root.adoptedStyleSheets = [sheet];
      // Không để trang xử lý phím và cú bấm dành cho nút.
      for (const e of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown', 'keyup', 'keypress', 'touchstart', 'touchend']) host.addEventListener(e, (x) => x.stopPropagation());
    }
    if (!host.isConnected) document.documentElement.append(host);
  }

  const ui = new Map(); // video → { box, dub, … }
  function build(v) {
    const box = make('div', 'w');
    const bar = make('div', 'bar');
    const get = make('button', 'i get');
    get.append(svg(LOGO));
    const mic = make('button', 'i mic');
    mic.append(svg(MIC));
    const panel = make('div', 'p');
    panel.hidden = true;
    const msg = make('div', 'm');
    msg.hidden = true;
    msg.setAttribute('role', 'status');
    for (const [b, k] of [[get, 'ovDownload'], [mic, 'ovDub']]) {
      b.title = S(k);
      b.setAttribute('aria-label', S(k));
    }
    bar.append(get, mic);
    const rec = make('div', 'p r');
    rec.hidden = true;
    box.append(bar, panel, rec, msg);
    root.append(box);
    const u = { v, box, dub: null, text: '' };
    let hide = 0;
    const say = (text, stay) => {
      u.text = text;
      msg.textContent = text;
      msg.hidden = !text;
      clearTimeout(hide);
      if (text && !stay) hide = setTimeout(() => (msg.hidden = true), 6000);
    };
    const grab = async (btn, extra) => {
      if (btn.getAttribute('aria-busy') === 'true') return;
      if (v.mediaKeys) return say(S('ovDrm'));
      btn.setAttribute('aria-busy', 'true');
      say(S('ovLooking'), true);
      try {
        const r = await ask('grab', { src: v.currentSrc || v.src || (String(v.srcObject) === '[object MediaSourceHandle]' ? 'blob:' : ''), duration: isFinite(v.duration) ? v.duration : 0, videos: ui.size, subs: await ownSubs(v), ...extra });
        say(r.say);
        if (r.record) offer(r.record, extra.dub ? { dub: true, to: extra.to } : null);
      } catch (e) {
        say(e.message);
      }
      btn.removeAttribute('aria-busy');
      return u.text;
    };
    // ---- Ghi lại khi không tải thẳng được ----
    const showRec = (on) => {
      if (on) panel.hidden = true;
      rec.hidden = !on;
      box.toggleAttribute('data-open', on);
      place(u);
    };
    const offer = ({ reload }, extra) => {
      rec.textContent = '';
      const label = make('label', '', S('recSpeed'));
      const rate = make('select');
      for (const x of [1, 2, 4, 8, 16]) rate.append(new Option(`${x}×${isFinite(v.duration) ? ' · ' + S('recMins').replace('{m}', Math.max(1, Math.ceil(v.duration / 60 / x))) : ''}`, x));
      rate.value = 4;
      label.append(rate);
      const go = make('button', 'b go', S('recGo'));
      const no = make('button', 'l', S('notNow'));
      rec.append(make('b', '', S('recTitle')), make('p', '', S('recWhy') + (reload ? ' ' + S('recReloads') : '')), label, go, no);
      on(no, () => showRec(false));
      on(go, async () => {
        go.disabled = true;
        go.textContent = S('recWait');
        try {
          await ask('record', { rate: +rate.value, extra });
          watch(extra);
        } catch (e) {
          showRec(false);
          say(e.message);
        }
      });
      showRec(true);
    };
    /** Theo dõi bản ghi đang chạy; video hết thì tự mở trang lưu. */
    const watch = (extra) => {
      u.unwatch?.();
      rec.textContent = '';
      const line = make('p');
      const track = make('div', 't');
      const fill = make('i');
      track.append(fill);
      const stop = make('button', 'b go', S('recFinish'));
      rec.append(make('b', '', S('recNow')), track, line, make('p', '', S('recKeep')), stop);
      let done = false;
      const finish = async (error) => {
        if (done) return;
        done = true;
        clearInterval(timer);
        showRec(false);
        if (error) return say(error);
        say(S('recWait'), true);
        await ask('saveRecord', { subs: await ownSubs(v), extra }).then(() => say(''), (e) => say(e.message));
      };
      const timer = setInterval(async () => {
        if (!alive()) return clearInterval(timer), showRec(false);
        const st = await ask('recorded').catch(() => null);
        if (!st || done) return;
        if (st.drm) return finish(S('ovDrm'));
        if (st.finished) return finish(); // hết video: bộ ghi trong trang đã tự dừng
        if (!st.on) return u.unwatch(), showRec(false); // đã dừng từ cửa sổ Grabber
        const part = st.video?.d > 0 && isFinite(st.video.d) ? Math.min(1, st.video.t / st.video.d) : 0;
        fill.style.width = part * 100 + '%';
        line.textContent = `${Math.round(part * 100)}% · ${(st.bytes / 1048576).toFixed(1)} MB`;
      }, 1000);
      u.unwatch = () => {
        done = true;
        clearInterval(timer);
      };
      on(stop, () => finish());
      showRec(true);
    };
    // Chỉ nhận cú bấm thật của người dùng (trang không thể tự kích hoạt để tiêu key).
    const on = (el, fn) => el.addEventListener('click', (e) => e.isTrusted && fn(e));
    on(get, () => grab(get, {}));

    const field = (label, opts, value, key) => {
      const l = make('label', '', label);
      const s = make('select');
      for (const [val, text] of opts) s.append(new Option(text, val));
      s.value = value;
      s.addEventListener('change', () => {
        cfg[key] = s.value;
        ask('set', { [key]: s.value }).catch(() => {});
        if (u.dub) toggle().then(toggle);
      });
      l.append(s);
      panel.append(l);
      return s;
    };
    const lang = field(S('exTarget'), cfg.targets, cfg.target, 'target');
    const voice = field(S('ovVoice'), [['browser', S('voiceBrowser')], ['gemini', S('voiceGemini')]], cfg.voice, 'voice');
    const go = make('button', 'b go', S('ovStart'));
    const saveDub = make('button', 'b', S('ovSaveDub'));
    const set = make('button', 'l', S('settings'));
    panel.append(go, saveDub, set);
    on(mic, () => {
      if (!rec.hidden) return;
      panel.hidden = !panel.hidden;
      box.toggleAttribute('data-open', !panel.hidden);
      if (!panel.hidden) [lang.value, voice.value] = [cfg.target, cfg.voice];
      place(u);
    });
    on(saveDub, () => grab(saveDub, { dub: true, to: lang.value }));
    on(set, () => ask('settings').catch((e) => say(e.message)));
    const toggle = async () => {
      if (u.dub) return u.dub.stop();
      if (v.mediaKeys) return say(S('ovDrm'));
      for (const x of ui.values()) x.dub?.stop();
      const d = (u.dub = new Dub(v, lang.value, voice.value, (m) => say(m)));
      d.onStop = (m) => {
        if (u.dub === d) u.dub = null;
        go.textContent = S('ovStart');
        box.removeAttribute('data-on');
        say(m);
      };
      go.textContent = S('ovStop');
      box.setAttribute('data-on', '');
      say(S('ovPreparing'), true);
      await d.start().catch((e) => d.stop(e.message));
    };
    on(go, toggle);
    // Popup điều khiển cùng một chỗ với các nút trên video.
    u.start = (to, how) => {
      u.dub?.stop();
      [lang.value, voice.value] = [to, how];
      return toggle();
    };
    u.watch = watch;
    u.save = (to) => grab(saveDub, { dub: true, to, popup: true });
    return u;
  }

  function place(u) {
    const r = u.v.getBoundingClientRect();
    const seen = Math.min(r.right, innerWidth) - Math.max(r.left, 0) >= MIN_W * 0.7 && Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) >= 60;
    const show = cfg.on && r.width >= MIN_W && r.height >= MIN_H && seen && !document.fullscreenElement && (u.v.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true);
    u.box.style.display = show ? '' : 'none';
    if (!show) return;
    const w = u.box.hasAttribute('data-open') ? 264 : 74;
    u.box.style.left = Math.max(4, Math.min(r.left + 10, innerWidth - w - 4)) + 'px';
    u.box.style.top = Math.max(4, Math.min(r.top + 10, innerHeight - 44)) + 'px';
  }

  let deep = 0;
  let shadows = [];
  function videos() {
    // Nhiều trình phát đặt <video> trong shadow DOM; duyệt cả trang khá nặng nên chỉ làm thưa.
    if (deep++ % 4 === 0) {
      shadows = [];
      const walk = (n) => {
        for (const e of n.querySelectorAll('*')) {
          if (!e.localName.includes('-') && !e.shadowRoot) continue;
          let sr = e.shadowRoot;
          try {
            sr ||= chrome.dom.openOrClosedShadowRoot(e);
          } catch {}
          if (sr) shadows.push(sr), walk(sr);
        }
      };
      walk(document);
    }
    return [document, ...shadows].flatMap((n) => [...n.querySelectorAll('video')]);
  }
  let raf = 0;
  const placeAll = () => {
    raf ||= requestAnimationFrame(() => {
      raf = 0;
      for (const u of ui.values()) place(u);
    });
  };
  let looping = false;
  async function scan(force) {
    if (!alive()) {
      // Extension vừa cập nhật: script cũ này không còn dùng được → dọn sạch.
      clearInterval(loop);
      for (const u of ui.values()) u.dub?.stop();
      host?.remove();
      return;
    }
    if ((document.hidden && force !== true) || looping) return;
    looping = true;
    try {
      const now = new Set(videos().filter((v) => v.isConnected && v.clientWidth >= MIN_W && v.clientHeight >= MIN_H));
      for (const [v, u] of ui) {
        if (now.has(v) || (u.dub && v.isConnected)) continue;
        u.dub?.stop();
        u.box.remove();
        ui.delete(v);
      }
      if (now.size) {
        cfg ||= await ask('init');
        if (!cfg.on && !wanted) return clearInterval(loop);
        mount();
        for (const v of now) if (!ui.has(v) && ui.size < 40) ui.set(v, build(v));
      }
      placeAll();
    } catch (e) {
      console.debug('Grabber', e);
    } finally {
      looping = false;
    }
  }
  // ---------- Cho popup gọi (cùng isolated world, trang không thấy) ----------
  let wanted = false; // popup cần lồng tiếng dù nút trên video đang tắt
  const area = (v) => {
    const r = v.getBoundingClientRect();
    return Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
  };
  const usable = () => videos().filter((v) => v.clientWidth >= MIN_W && v.clientHeight >= MIN_H);
  const mainVideo = () => [...ui.values()].find((u) => u.dub)?.v || usable().sort((a, b) => area(b) * (b.paused ? 1 : 4) - area(a) * (a.paused ? 1 : 4))[0];
  async function mainUi() {
    wanted = true;
    clearInterval(loop);
    loop = setInterval(scan, 1000);
    for (let i = 0; i < 20 && !ui.has(mainVideo()); i++) {
      await scan(true);
      await new Promise((r) => setTimeout(r, i ? 50 : 0));
    }
    return ui.get(mainVideo());
  }
  window.__vdOverlay = {
    alive,
    state() {
      const v = mainVideo();
      if (!v) return { area: 0 };
      const u = ui.get(v);
      const d = u?.dub;
      return { area: Math.max(1, area(v)), on: !!d, live: !!d?.timer, paused: v.paused, drm: !!v.mediaKeys, text: u?.text || '', line: d?.timer ? d.lines[Math.max(0, d.at)] || '' : '' };
    },
    start: (to, voice) => void mainUi().then((u) => u?.start(to, voice)),
    stop: () => void [...ui.values()].forEach((u) => u.dub?.stop()),
    save: async (to) => (await mainUi())?.save(to),
    recording: (extra) => void mainUi().then((u) => u?.watch(extra)),
    config(patch) {
      if (cfg) Object.assign(cfg, patch);
    },
  };

  let loop = setInterval(scan, 1000);
  addEventListener('scroll', placeAll, { capture: true, passive: true });
  addEventListener('resize', placeAll, { passive: true });
  document.addEventListener('fullscreenchange', placeAll);
  scan();
})();
