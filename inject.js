// Chạy trong MAIN world của trang, từ document_start.
// 1) Phát hiện DRM thật sự đang dùng (setMediaKeys) để cảnh báo — không can thiệp vào DRM.
// 2) Soi nội dung response fetch/XHR để nhận ra playlist HLS/DASH/phụ đề bị ngụy trang
//    (không có đuôi .m3u8, content-type sai, hoặc nạp từ blob:).
// 3) Ghi lại dữ liệu mà player nạp vào MediaSource (khi người dùng bật ghi).
(() => {
  if (window.__vd) return;
  // late = script được chèn sau khi trang đã chạy (popup tự chèn) → có thể đã lỡ init segment
  const S = (window.__vd = { drm: null, drmProbe: null, found: [], sbs: [], recording: false, late: document.readyState !== 'loading' });
  const MAX_FOUND = 300;
  const MAX_TEXT = 2 * 1024 * 1024;

  // ---------- 1. DRM ----------
  try {
    const nav = navigator;
    if (nav.requestMediaKeySystemAccess) {
      const orig = nav.requestMediaKeySystemAccess.bind(nav);
      nav.requestMediaKeySystemAccess = function (ks, cfg) {
        S.drmProbe = String(ks); // nhiều player chỉ "dò" khả năng, chưa chắc dùng DRM
        return orig(ks, cfg);
      };
    }
    const origSet = HTMLMediaElement.prototype.setMediaKeys;
    if (origSet) {
      HTMLMediaElement.prototype.setMediaKeys = function (mk) {
        if (mk) {
          S.drm = S.drmProbe || 'EME';
          try { document.documentElement.setAttribute('data-vd-drm', S.drm); } catch (_) {}
        }
        return origSet.call(this, mk);
      };
    }
  } catch (_) {}

  // ---------- 2. Soi nội dung response ----------
  function sniffText(head) {
    const t = head.replace(/^\uFEFF/, '').trimStart();
    if (t.startsWith('#EXTM3U')) return 'hls';
    if (t.startsWith('WEBVTT')) return 'subtitle';
    if (/^(<\?xml[^>]*>\s*)?<MPD[\s>]/.test(t)) return 'dash';
    if (/^\{\s*"wireMagic"\s*:\s*"pb3"/.test(t)) return 'subtitle'; // phụ đề YouTube mà trình phát đã nạp
    if (/^1\r?\n\d\d:\d\d:\d\d,\d{3} --> /.test(t)) return 'subtitle';
    return null;
  }
  // Phụ đề JSON của YouTube → WebVTT.
  function json3ToVtt(text) {
    const at = (ms) => new Date(ms).toISOString().slice(11, 23);
    const list = [];
    for (const e of JSON.parse(text).events || []) {
      const s = (e.segs || []).map((x) => x.utf8 || '').join('').trim();
      if (s) list.push({ a: e.tStartMs || 0, b: (e.tStartMs || 0) + (e.dDurationMs || 2000), s });
    }
    // Phụ đề tự động chạy cuộn, dòng sau chồng lên dòng trước → cắt cho khỏi chồng.
    return 'WEBVTT\n\n' + list.map((c, i) => `${at(c.a)} --> ${at(list[i + 1] ? Math.min(c.b, Math.max(c.a + 1, list[i + 1].a)) : c.b)}\n${c.s}\n`).join('\n');
  }
  function record(url, kind, text) {
    if (!url) return;
    if (kind === 'subtitle' && text.trimStart().startsWith('{')) text = json3ToVtt(text);
    // Player tải lại cùng URL (đổi bài, mở lại) → cập nhật thời điểm và nội dung mới nhất.
    const old = S.found.findIndex((f) => f.url === url);
    if (old >= 0) S.found.splice(old, 1);
    const item = { url, kind, time: Date.now(), format: kind === 'hls' ? 'm3u8' : kind === 'dash' ? 'mpd' : text.trimStart().startsWith('WEBVTT') ? 'vtt' : 'srt' };
    // Chỉ giữ nội dung khi URL không tải lại được từ ngoài trang (blob:/data:)
    if (!/^https?:/.test(url) || kind === 'subtitle') item.text = text.length <= MAX_TEXT ? text : undefined;
    S.found.push(item);
    if (S.found.length > MAX_FOUND) {
      // Ưu tiên bỏ playlist cũ; phụ đề giữ lại lâu hơn.
      const i = S.found.findIndex((f) => f.kind !== 'subtitle');
      S.found.splice(i >= 0 && i < S.found.length - 1 ? i : 0, 1);
    }
  }
  const SKIP_CT = /^(video\/(?!.*mpegurl)|audio\/(?!.*mpegurl)|font\/|text\/css|text\/html|application\/(javascript|wasm)|text\/javascript)/i;

  try {
    const origFetch = window.fetch;
    window.fetch = function (...args) {
      const p = origFetch.apply(this, args);
      p.then((res) => {
        try {
          const ct = res.headers.get('content-type') || '';
          const len = +res.headers.get('content-length') || 0;
          if (SKIP_CT.test(ct) || len > MAX_TEXT || !res.body) return;
          const url = res.url || (args[0] && (args[0].url || String(args[0])));
          // Chỉ đọc chunk đầu; nếu không giống playlist thì hủy luôn (không đọc hết segment).
          const reader = res.clone().body.getReader();
          (async () => {
            const first = await reader.read();
            if (first.done || !first.value) return;
            const head = new TextDecoder().decode(first.value.subarray(0, 1024));
            const kind = sniffText(head);
            if (!kind) return reader.cancel().catch(() => {});
            const parts = [first.value];
            let size = first.value.byteLength;
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              parts.push(value);
              size += value.byteLength;
              if (size > MAX_TEXT) return reader.cancel().catch(() => {});
            }
            record(url, kind, await new Blob(parts).text());
          })().catch(() => {});
        } catch (_) {}
      }).catch(() => {});
      return p;
    };
  } catch (_) {}

  try {
    const X = XMLHttpRequest.prototype;
    const origOpen = X.open;
    X.open = function (method, url) {
      this.__vdUrl = url;
      return origOpen.apply(this, arguments);
    };
    const origSend = X.send;
    X.send = function () {
      this.addEventListener('load', () => {
        try {
          const url = this.responseURL || String(this.__vdUrl || '');
          const rt = this.responseType;
          let txt = null;
          if (rt === '' || rt === 'text') txt = this.responseText;
          else if (rt === 'arraybuffer' && this.response && this.response.byteLength < MAX_TEXT) {
            const head = new TextDecoder().decode(new Uint8Array(this.response, 0, Math.min(1024, this.response.byteLength)));
            if (sniffText(head)) txt = new TextDecoder().decode(this.response);
          }
          if (txt && txt.length < MAX_TEXT) {
            const kind = sniffText(txt.slice(0, 1024));
            if (kind) record(url, kind, txt);
          }
        } catch (_) {}
      });
      return origSend.apply(this, arguments);
    };
  } catch (_) {}

  // ---------- 3. Ghi MediaSource ----------
  // Facebook Reels… chạy MediaSource trong Worker, nơi script này không với tới. Báo là trình duyệt không hỗ trợ
  // để trình phát dùng cách thông thường ngay trên trang.
  const msUrl = new WeakMap(); // MediaSource → địa chỉ blob: gắn vào thẻ <video>
  try {
    for (const M of [window.MediaSource, window.ManagedMediaSource]) {
      if (M?.canConstructInDedicatedWorker) Object.defineProperty(M, 'canConstructInDedicatedWorker', { value: false, configurable: true, enumerable: true });
    }
    const origUrl = URL.createObjectURL;
    URL.createObjectURL = function (x) {
      const url = origUrl.apply(this, arguments);
      if ([window.MediaSource, window.ManagedMediaSource].some((M) => M && x instanceof M)) msUrl.set(x, url);
      return url;
    };
  } catch (_) {}

  // Player thường nạp sẵn 30–60 giây trước khi người dùng bấm ghi và KHÔNG nạp lại khi tua về 0,
  // nên luôn giữ phần nạp đầu tiên (`pre`) để bản ghi không bị mất đoạn đầu.
  const PRE_MAX = 64 * 1024 * 1024;
  let preBytes = 0;
  function dropPre(r) {
    for (const c of r.pre) preBytes -= c.u8.byteLength;
    r.pre = [];
    r.preInit = null;
  }
  const newRec = (extra) => ({ id: S.sbs.length, init: null, chunks: [], bytes: 0, pre: [], preInit: null, preFull: false, appends: 0, created: Date.now(), ...extra });
  // Thêm một lần append vào danh sách, luôn kèm init segment đang dùng ở phía trước.
  function push(list, r, u8, off, lastInit) {
    if (r.init && lastInit !== r.init && u8 !== r.init) list.push({ u8: r.init, off });
    list.push({ u8, off });
    return r.init;
  }
  function keep(r, u8, off) {
    if (!r.preFull && preBytes + u8.byteLength > PRE_MAX) {
      for (const x of S.sbs) if (x !== r && !isLive(x)) dropPre(x);
      if (preBytes + u8.byteLength > PRE_MAX) r.preFull = true;
    }
    if (!r.preFull) {
      const n = r.pre.length;
      r.preInit = push(r.pre, r, u8, off, r.preInit);
      for (const c of r.pre.slice(n)) preBytes += c.u8.byteLength;
    }
    if (S.recording) {
      const n = r.chunks.length;
      r.lastInit = push(r.chunks, r, u8, off, r.lastInit);
      for (const c of r.chunks.slice(n)) r.bytes += c.u8.byteLength;
    }
  }
  const sbMap = new WeakMap();
  function u8Of(data) {
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    return null;
  }
  function isInit(u8) {
    if (u8.length >= 4 && u8[0] === 0x1a && u8[1] === 0x45 && u8[2] === 0xdf && u8[3] === 0xa3) return true; // WebM EBML
    let off = 0;
    for (let i = 0; i < 4 && off + 8 <= u8.length; i++) {
      const size = ((u8[off] << 24) | (u8[off + 1] << 16) | (u8[off + 2] << 8) | u8[off + 3]) >>> 0;
      const type = String.fromCharCode(u8[off + 4], u8[off + 5], u8[off + 6], u8[off + 7]);
      if (type === 'moov' || type === 'ftyp') return true;
      if (size < 8) break;
      off += size;
    }
    return false;
  }
  function guessMime(u8) {
    if (!u8 || u8.length < 8) return 'video/mp4;unknown';
    if (u8[0] === 0x1a && u8[1] === 0x45 && u8[2] === 0xdf && u8[3] === 0xa3) return 'video/webm';
    // Tìm handler 'vide' / 'soun' trong moov (init) hoặc đoán theo kích thước đoạn
    const n = Math.min(u8.length, 4096);
    for (let i = 0; i + 4 < n; i++) {
      if (u8[i] === 0x76 && u8[i + 1] === 0x69 && u8[i + 2] === 0x64 && u8[i + 3] === 0x65) return 'video/mp4';
      if (u8[i] === 0x73 && u8[i + 1] === 0x6f && u8[i + 2] === 0x75 && u8[i + 3] === 0x6e) return 'audio/mp4';
    }
    return 'video/mp4;unknown';
  }

  try {
    const MS = window.MediaSource || window.ManagedMediaSource;
    if (MS && window.SourceBuffer) {
      const origAdd = MS.prototype.addSourceBuffer;
      MS.prototype.addSourceBuffer = function (mime) {
        const sb = origAdd.call(this, mime);
        for (const x of S.sbs) if (!isLive(x)) dropPre(x);
        const rec = newRec({ mime: String(mime), sb, ms: this });
        sbMap.set(sb, rec);
        S.sbs.push(rec);
        return sb;
      };
      const origAppend = SourceBuffer.prototype.appendBuffer;
      SourceBuffer.prototype.appendBuffer = function (data) {
        let rec = sbMap.get(this);
        try {
          if (!rec) {
            // SourceBuffer tạo trước khi script được chèn → đăng ký muộn, đoán loại từ dữ liệu.
            rec = newRec({ mime: guessMime(u8Of(data)), late: true, sb: this });
            sbMap.set(this, rec);
            S.sbs.push(rec);
          } else if (rec.late && /unknown/.test(rec.mime)) {
            rec.mime = guessMime(u8Of(data));
          }
        } catch (_) {}
        if (rec) {
          try {
            if (S.recording && moved()) endRecording(); // dữ liệu này đã là của video sau
            const u8 = u8Of(data);
            if (u8) {
              rec.appends++;
              rec.last = Date.now();
              const init = isInit(u8);
              if (init || S.recording || !rec.preFull) {
                const copy = u8.slice();
                if (init) rec.init = copy;
                keep(rec, copy, this.timestampOffset || 0);
              }
            }
          } catch (_) {}
        }
        return origAppend.call(this, data);
      };
    }
  } catch (_) {}

  function mainVideo() {
    let best = null, area = -1;
    for (const v of document.querySelectorAll('video')) {
      const a = (v.videoWidth || 1) * (v.videoHeight || 1) + (v.paused ? 0 : 1e9);
      if (a > area) { area = a; best = v; }
    }
    return best;
  }

  // ---- Tự dừng khi hết video, trước khi trang chuyển sang video khác ----
  const YT = /(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname);
  const AD_MAX = 90; // giây: video dài hơn chắc không phải quảng cáo
  const pageKey = () => location.pathname + '|' + (new URLSearchParams(location.search).get('v') || '');
  const moved = () => !!S.page && S.page !== pageKey();
  const inAd = () => YT && !!document.querySelector('.html5-video-player.ad-showing, .html5-video-player.ad-interrupting');
  let watched = null;
  let ticker = 0;
  let endedAt = 0;
  let last = null; // vị trí phát lần trước, để nhận ra video tự lặp lại
  let shown = new Set(); // nguồn mà thẻ <video> đang ghi đã phát
  // Video đang ghi hoặc vừa ghi xong; trang có thể còn video khác đã nạp sẵn.
  const current = () => ((S.recording || S.finished) && watched?.isConnected && !moved() ? watched : mainVideo());
  function endRecording() {
    S.moved = moved();
    S.finished = true;
    if (!S.moved) watched?.pause(); // chặn tự chuyển bài
    S.stopRecording();
  }
  function onTime() {
    const v = watched;
    if (!S.recording || !v) return;
    if (moved()) return endRecording();
    S.title = document.title;
    if (v.currentSrc) shown.add(v.currentSrc);
    // Reels tự phát lại từ đầu và không báo 'ended' → dừng khi vị trí phát quay vòng.
    const was = last;
    last = { t: v.currentTime, d: v.duration, src: v.currentSrc };
    if (was && !inAd() && was.src === last.src && was.d === last.d && was.d - was.t < Math.max(1, v.playbackRate) && last.t < was.d / 2) return endRecording();
    // YouTube chuyển bài ngay khi hết → dừng sát cuối, khi trình phát đã nạp đủ tới hết video.
    if (YT && !inAd() && isFinite(v.duration) && v.duration > 0 && !v.seeking && v.duration - v.currentTime < 0.5 * v.playbackRate) {
      const b = v.buffered;
      if (b.length && b.end(b.length - 1) >= v.duration - 0.5) endRecording();
    }
  }
  function onEnded() {
    if (!S.recording || !watched || inAd()) return;
    endedAt = Date.now();
    if (YT || watched.duration >= AD_MAX) endRecording();
  }
  function follow(v) {
    if (v === watched) return;
    watched?.removeEventListener('timeupdate', onTime);
    watched?.removeEventListener('ended', onEnded);
    watched = v;
    v?.addEventListener('timeupdate', onTime);
    v?.addEventListener('ended', onEnded);
  }
  function tick() {
    if (!S.recording) return clearInterval(ticker);
    if (!watched?.isConnected) follow(mainVideo());
    onTime();
    // Video ngắn có thể là quảng cáo: chỉ coi là hết khi không có gì phát tiếp sau vài giây.
    if (S.recording && watched?.ended && !inAd() && endedAt && Date.now() - endedAt >= 3000) endRecording();
  }

  S.startRecording = (rate = 1, fromStart = true) => {
    // Bắt đầu bằng phần player đã nạp sẵn (và bản ghi trước của cùng video, nếu có).
    // Dữ liệu trùng thời điểm được lib/mux.js loại bỏ khi ghép.
    for (const r of S.sbs) {
      const live = isLive(r);
      if (!live) dropPre(r);
      const had = new Set(r.pre.map((c) => c.u8));
      r.chunks = live ? [...r.pre, ...r.chunks.filter((c) => !had.has(c.u8))] : [];
      r.bytes = r.chunks.reduce((a, c) => a + c.u8.byteLength, 0);
      r.lastInit = r.chunks.length ? r.lastInit || r.preInit : null;
    }
    Object.assign(S, { recording: true, finished: false, moved: false, page: pageKey(), title: document.title });
    endedAt = 0;
    last = null;
    shown = new Set();
    const v = mainVideo();
    follow(v);
    clearInterval(ticker);
    ticker = setInterval(tick, 500);
    if (v) {
      if (fromStart) v.currentTime = 0;
      v.defaultPlaybackRate = rate; // giữ tốc độ khi trình phát đổi nguồn (hết quảng cáo)
      v.playbackRate = rate;
      v.play().catch(() => {});
    }
  };
  S.stopRecording = () => {
    const v = current();
    S.recording = false;
    clearInterval(ticker);
    if (v) v.defaultPlaybackRate = v.playbackRate = 1;
  };
  S.clear = () => { for (const r of S.sbs) { r.chunks = []; r.bytes = 0; r.lastInit = null; } };
  // SourceBuffer còn gắn với MediaSource đang mở (player tạo lại MediaSource khi đổi video/chất lượng).
  function isLive(r) {
    try {
      if (r.ms) return r.ms.readyState !== 'closed' && [...r.ms.sourceBuffers].includes(r.sb);
      return Date.now() - (r.last || 0) < 60000;
    } catch (_) {
      return true;
    }
  }
  S.status = () => {
    const v = current();
    return {
      recording: S.recording,
      finished: !!S.finished, // tự dừng vì hết video
      moved: !!S.moved, // trang đã sang video khác
      title: S.title || '',
      drm: S.drm,
      late: S.late,
      // Có đủ mọi dữ liệu player đã nạp từ đầu? (script cũ còn trong trang không có trường này)
      complete: S.sbs.some((r) => r.appends) && S.sbs.every((r) => !r.appends || !isLive(r) || (!r.late && !r.preFull)),
      hasMSE: !!(window.MediaSource || window.ManagedMediaSource),
      sbs: S.sbs.map((r) => ({ id: r.id, ms: r.ms ? S.sbs.findIndex((x) => x.ms === r.ms) : -1, mime: r.mime.replace(';unknown', ''), bytes: r.bytes, chunks: r.chunks.length, appends: r.appends, hasInit: !!r.init, live: isLive(r), own: shown.has(msUrl.get(r.ms)) })),
      found: S.found,
      video: v ? { t: v.currentTime, d: v.duration, ended: v.ended, rate: v.playbackRate } : null,
    };
  };
  // ---- Chuyển dữ liệu đã ghi sang extension (trang saver.html) theo từng phần ----
  // Không tự tải trong trang vì iframe sandbox (blob:null) bị Chrome chặn tải file.
  const prepared = {};
  function fileInfo(r) {
    const type = r.mime.split(';')[0].trim();
    const ext = /webm/.test(type) ? 'webm' : type === 'audio/mp4' ? 'm4a' : type === 'audio/mpeg' ? 'mp3' : /mp2t/.test(type) ? 'ts' : 'mp4';
    const kind = type.startsWith('audio') ? 'audio' : 'video';
    const sameKind = S.sbs.filter((x) => x.chunks.length && x.mime.split(';')[0] === r.mime.split(';')[0]).length > 1;
    return { type, ext, kind, suffix: `${kind}${sameKind ? '-' + (r.id + 1) : ''}` };
  }
  S.prepare = (id) => {
    const r = S.sbs[id];
    if (!r || !r.chunks.length) return null;
    const info = fileInfo(r);
    prepared[id] = new Blob(r.chunks.map((c) => c.u8), { type: info.type });
    return { ...info, size: prepared[id].size, hasInit: !!r.init, chunks: r.chunks.map((c) => [c.u8.byteLength, c.off]) };
  };
  S.readPart = (id, start, end) =>
    new Promise((resolve, reject) => {
      const b = prepared[id];
      if (!b) return reject(new Error('not prepared'));
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result); // data:...;base64,...
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(b.slice(start, end));
    });
  S.release = (id) => {
    delete prepared[id];
  };
})();
