// Service worker: lắng nghe request mạng của từng tab, ghi lại các URL video / playlist / phụ đề.
import { classify } from './lib/media.js';
import { navCut, otherVideo } from './lib/nav.js';
import { parsePlaylist, playlistContentType } from './lib/hls.js';
import { groupHls, groupSubs, guessLang } from './lib/group.js';
import { allowReferer } from './lib/net.js';
import { mvhdDuration } from './lib/mp4.js';
import { chooseSource } from './lib/pick.js';
import { getSubText } from './lib/subfetch.js';
import { dedupe, isNotSpeech, parseCues } from './lib/subtitles.js';
import { safeName, urlExt } from './lib/media.js';
import { plain, sentences, stretch, trim, fitRate } from './lib/dub.js';
import { detectLang, pairName, TranslateError, translateLines } from './lib/translate.js';
import { errText, pickSource } from './lib/dubjob.js';
import { speak } from './lib/ai.js';
import { baseLang, chromeLang, getSettings, saveSettings, TARGETS } from './lib/settings.js';
import { loadLang, t } from './lib/i18n.js';

// API key nằm ở storage.local → không cho content script đọc.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});

const MAX_ITEMS = 200;
const mem = new Map(); // tabId -> { [url]: item }
const loading = new Map();
const key = (tabId) => 'tab_' + tabId;

function getTab(tabId) {
  if (mem.has(tabId)) return Promise.resolve(mem.get(tabId));
  if (!loading.has(tabId)) {
    loading.set(
      tabId,
      chrome.storage.session.get(key(tabId)).then((r) => {
        if (!mem.has(tabId)) mem.set(tabId, r[key(tabId)] || {});
        loading.delete(tabId);
        return mem.get(tabId);
      })
    );
  }
  return loading.get(tabId);
}

function persist(tabId) {
  chrome.storage.session.set({ [key(tabId)]: mem.get(tabId) || {} }).catch(() => {});
  const n = Object.keys(mem.get(tabId) || {}).length;
  chrome.action.setBadgeText({ tabId, text: n ? String(n) : '' }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: '#c4f542' }).catch(() => {});
  chrome.action.setBadgeTextColor?.({ tabId, color: '#0a0b0f' }).catch(() => {});
}

async function addItem(tabId, item) {
  const items = await getTab(tabId);
  const old = items[item.url];
  if (old) {
    if (item.size > (old.size || 0)) old.size = item.size;
    old.time = item.time;
  } else {
    const urls = Object.keys(items);
    if (urls.length >= MAX_ITEMS) delete items[urls[0]];
    items[item.url] = item;
  }
  persist(tabId);
}

async function clearTab(tabId) {
  mem.set(tabId, {});
  persist(tabId);
}

// Lúc trình duyệt thật sự tải một trang mới trong tab (khác với SPA chỉ đổi URL).
const mainAt = new Map();
chrome.webRequest.onBeforeRequest.addListener(
  (d) => {
    if (d.tabId >= 0) mainAt.set(d.tabId, Date.now());
  },
  { urls: ['<all_urls>'], types: ['main_frame'] }
);

chrome.webRequest.onHeadersReceived.addListener(
  (d) => {
    if (d.initiator && d.initiator.startsWith('chrome-extension://')) return;
    if (d.statusCode >= 400) return;
    const h = {};
    for (const x of d.responseHeaders || []) h[x.name.toLowerCase()] = x.value;
    const info = classify(d.url, h['content-type'], h);
    if (!info) return;
    const item = { ...info, url: d.url, time: Date.now() };
    if (d.tabId >= 0) return void addItem(d.tabId, item);
    // Request từ Service Worker của trang: không có tabId → gán cho các tab cùng origin.
    if (!d.initiator) return;
    chrome.tabs.query({}).then((tabs) => {
      for (const t of tabs) {
        try {
          if (t.url && new URL(t.url).origin === d.initiator) addItem(t.id, item);
        } catch {}
      }
    });
  },
  { urls: ['<all_urls>'] },
  ['responseHeaders']
);

// Ghi lại header mà player thực sự gửi (Referer, Origin, Authorization, X-…) theo từng host,
// để trang tải của extension gửi y hệt — nhiều CDN trả 400/403 nếu thiếu.
const SKIP_HEADERS = new Set([
  'cookie', 'host', 'connection', 'content-length', 'accept-encoding', 'user-agent', 'range',
  'accept', 'accept-language', 'cache-control', 'pragma', 'priority', 'if-range', 'if-none-match',
  'if-modified-since', 'upgrade-insecure-requests', 'dnt',
]);
const lastHeaders = new Map();
chrome.webRequest.onSendHeaders.addListener(
  (d) => {
    if (d.initiator && d.initiator.startsWith('chrome-extension://')) return;
    let host;
    try {
      host = new URL(d.url).hostname;
    } catch {
      return;
    }
    const keep = {};
    for (const h of d.requestHeaders || []) {
      const n = h.name.toLowerCase();
      if (SKIP_HEADERS.has(n) || n.startsWith('sec-')) continue;
      keep[n] = h.value;
    }
    const json = JSON.stringify(keep);
    if (lastHeaders.get(host) === json) return;
    lastHeaders.set(host, json);
    chrome.storage.session.set({ ['hdr_' + host]: { headers: keep, time: Date.now() } }).catch(() => {});
  },
  { urls: ['<all_urls>'], types: ['xmlhttprequest', 'media', 'other'] },
  ['requestHeaders', 'extraHeaders']
);

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url) onNavigate(tabId, info.url).catch(() => {});
});
const navKey = (tabId) => 'nav_' + tabId;
const getNav = async (tabId) => (await chrome.storage.session.get(navKey(tabId)))[navKey(tabId)] || {};
async function onNavigate(tabId, url) {
  const nav = await getNav(tabId);
  const full = mainAt.get(tabId) || 0;
  mainAt.delete(tabId);
  const now = Date.now();
  const cut = navCut({ oldUrl: nav.url, newUrl: url, now, mainAt: full });
  await chrome.storage.session.set({ [navKey(tabId)]: { url, cut: cut || nav.cut || 0 } });
  if (!cut) return; // chỉ đổi query/hash → giữ nguyên
  const items = await getTab(tabId);
  // Tải trang mới: bỏ mục của trang cũ. SPA: giữ lại, popup xếp xuống mục "khác" (trang cuộn kiểu feed tải trước video kế tiếp).
  for (const [u, it] of Object.entries(items)) {
    if (it.time < cut && full) delete items[u];
  }
  persist(tabId);
}
chrome.tabs.onRemoved.addListener((tabId) => {
  mem.delete(tabId);
  mainAt.delete(tabId);
  chrome.storage.session.remove([key(tabId), navKey(tabId)]).catch(() => {});
});

// ---- Tải file: thử trình tải của Chrome; máy chủ từ chối (thiếu Referer…) → trang filesave.html tự tải ----
const DL = 'dl_';
async function downloadMedia({ url, filename, ref, index }) {
  const id = await chrome.downloads.download({ url, filename, saveAs: false });
  await chrome.storage.session.set({ [DL + id]: { url, filename, ref, index } });
  const [d] = await chrome.downloads.search({ id }); // có thể đã hỏng trước khi kịp lưu
  if (d?.state === 'interrupted') await fallback(id, d.error);
  return id;
}
async function fallback(id, error) {
  const k = DL + id;
  const job = (await chrome.storage.session.get(k))[k];
  if (!job) return;
  await chrome.storage.session.remove(k);
  if (!/^SERVER_|^NETWORK_FAILED|^FILE_FAILED/.test(error || '')) return; // người dùng hủy, hết đĩa…
  chrome.downloads.erase({ id }).catch(() => {});
  const q = new URLSearchParams({ src: job.url, name: job.filename, ref: job.ref || '' });
  chrome.tabs.create({ url: chrome.runtime.getURL('filesave.html') + '?' + q, index: job.index });
}
chrome.downloads.onChanged.addListener((d) => {
  if (d.state?.current === 'interrupted') fallback(d.id, d.error?.current);
  else if (d.state?.current === 'complete') chrome.storage.session.remove(DL + d.id).catch(() => {});
});

// Trang đã nạp video trước khi bộ ghi kịp theo dõi → tải lại trang rồi tự ghi khi player nạp dữ liệu.
// Chạy ở đây vì popup có thể đóng khi người dùng bấm phát trong trang.
const pendingRecord = new Map(); // tabId → lần yêu cầu mới nhất
async function recordAfterReload({ tabId, origin, rate }) {
  const token = {};
  pendingRecord.set(tabId, token);
  try {
    // Đánh dấu trang cũ để không bắt đầu ghi nhầm trước khi nó được thay.
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, world: 'MAIN', injectImmediately: true, func: () => void (window.__vdOld = true) }).catch(() => {});
    await chrome.tabs.reload(tabId);
    const until = Date.now() + 5 * 60 * 1000;
    while (Date.now() < until && pendingRecord.get(tabId) === token) {
      await new Promise((r) => setTimeout(r, 500));
      if (!(await chrome.tabs.get(tabId).catch(() => null))) return false;
      const res = await chrome.scripting
        .executeScript({
          target: { tabId, allFrames: true },
          world: 'MAIN',
          injectImmediately: true,
          func: (want, speed) => {
            const vd = window.__vd;
            if (!vd || window.__vdOld || location.origin !== want) return false;
            const st = vd.status();
            if (st.recording) return true;
            if (!st.video || !st.sbs.some((s) => s.live && s.appends > 0 && s.hasInit)) return false;
            vd.startRecording(speed, true);
            return true;
          },
          args: [origin, rate],
        })
        .catch(() => []);
      const hit = res.find((r) => r.result);
      if (hit) return { frameId: hit.frameId };
    }
    return false;
  } finally {
    if (pendingRecord.get(tabId) === token) pendingRecord.delete(tabId);
  }
}

// ---- Sau khi extension được tải lại ----
// Popup thấy bản mới trên đĩa thì tải lại extension, rồi nhờ phần này tải lại trang đang xem.
chrome.storage.local.get('reloadTab').then(async ({ reloadTab }) => {
  if (!reloadTab) return;
  await chrome.storage.local.remove('reloadTab');
  await chrome.tabs.reload(reloadTab);
}).catch(() => {});
// Nút trên video ở các trang đang mở thuộc về bản cũ và đã ngừng chạy → gắn lại.
chrome.runtime.onInstalled.addListener(async () => {
  for (const tab of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'], discarded: false }))
    chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['overlay.js'] }).catch(() => {});
});

// ---- Nút trên video (overlay.js) ----
const quick = (p, ms, def) => Promise.race([p, new Promise((r) => setTimeout(() => r(def), ms))]).catch(() => def);

/** Mọi thứ script trong trang đã thấy: playlist, phụ đề, DRM. */
async function pageFinds(tabId) {
  const res = await chrome.scripting
    .executeScript({ target: { tabId, allFrames: true }, world: 'MAIN', injectImmediately: true, func: () => (window.__vd ? { found: window.__vd.found, drm: window.__vd.drm } : null) })
    .catch(() => []);
  const found = res.flatMap((r) => (r.result?.found || []).map((f) => ({ ...f, frameId: r.frameId })));
  return { found, drm: new Map(res.map((r) => [r.frameId, r.result?.drm])) };
}

async function gather(tab) {
  const [items, { found, drm }, nav] = await Promise.all([getTab(tab.id), pageFinds(tab.id), getNav(tab.id)]);
  const cut = nav.cut || 0;
  const inline = {};
  for (const f of found) if (f.text !== undefined) inline[f.url] = f.text;
  const all = [...Object.values(items), ...found.map(({ text, ...f }) => f)].filter((x) => (x.time || 0) >= cut);
  const playlist = async (url) => {
    let text = inline[url];
    if (text === undefined) {
      await allowReferer(url, tab.url);
      text = await (await fetch(url, { credentials: 'include' })).text();
    }
    return parsePlaylist(text, /^https?:/.test(url) ? url : tab.url);
  };
  const lists = all.filter((x) => x.kind === 'hls');
  const pls = await Promise.all(lists.map((x) => quick(playlist(x.url), 6000, null)));
  const groups = groupHls(lists.map((x, i) => ({ url: x.url, time: x.time, pl: pls[i] }))).filter((g) => g.pl && (g.pl.isMaster || playlistContentType(g.pl) !== 'vtt'));
  return { all, inline, drm, playlist, groups };
}

async function lengthOf(g, playlist) {
  if (!g.pl.isMaster) return g.pl.endList ? g.pl.duration : 0;
  const url = g.children[0] || g.pl.variants[g.pl.variants.length - 1]?.url;
  const pl = url && (await quick(playlist(url), 5000, null));
  return pl && !pl.isMaster && pl.endList ? pl.duration : 0;
}
async function fileLength(url, ref) {
  await allowReferer(url, ref);
  const r = await fetch(url, { credentials: 'include', headers: { Range: 'bytes=0-4095' } });
  if (r.status === 206) return mvhdDuration(new Uint8Array(await r.arrayBuffer()));
  r.body?.cancel();
  return 0;
}

/** Phụ đề của video đang xem, dạng chuyển được sang trang khác. */
async function gatherSubs(tab, g, own) {
  const raw = g.all
    .filter((x) => x.kind === 'subtitle' && ['vtt', 'srt', ''].includes(x.format || '') && !otherVideo(x.url, tab.url))
    .filter((x) => g.inline[x.url] === undefined || !isNotSpeech(parseCues(g.inline[x.url])))
    .map((x) => ({ url: x.url, label: x.label || '', lang: x.lang || guessLang(x.url, x.label), time: x.time, frameId: x.frameId }));
  for (const o of own || []) raw.push({ vtt: o.vtt, label: o.label, lang: o.lang, cues: true, partial: o.partial, time: Date.now() });
  const master = g.groups.find((x) => x.pl.isMaster && x.pl.media.some((m) => m.TYPE === 'SUBTITLES' && m.URI));
  const { primary } = groupSubs(raw, { dropSegments: !!master });
  const subs = primary.map(({ label, lang, url, vtt, segs, frameId, partial }) => ({ label, lang, url, vtt, segs, frameId, partial }));
  if (master)
    for (const m of master.pl.media.filter((x) => x.TYPE === 'SUBTITLES' && x.URI)) {
      const lang = baseLang(m.LANGUAGE);
      const old = subs.findIndex((s) => baseLang(s.lang) === lang);
      if (old >= 0 && !subs[old].partial) continue; // đã có bản đầy đủ
      if (old >= 0) subs.splice(old, 1);
      subs.push({ label: m.NAME || '', lang, playlist: m.URI });
    }
  return subs;
}
async function subTextOf(s, tab, g) {
  const opt = { inline: g.inline, tabId: tab.id, frameId: s.frameId, ref: tab.url };
  if (s.vtt !== undefined) return s.vtt;
  let segs = s.segs;
  if (s.playlist) {
    const first = await getSubText(s.playlist, opt);
    if (!first.trimStart().startsWith('#EXTM3U')) return first;
    segs = parsePlaylist(first, s.playlist).segments.map((x) => x.url);
  }
  if (!segs) return getSubText(s.url, opt);
  const out = [];
  for (let i = 0; i < segs.length; i += 8) out.push(...(await Promise.all(segs.slice(i, i + 8).map((u) => getSubText(u, { ...opt, segment: true })))));
  return out.join('\n\n');
}

/** Gọi bộ ghi (inject.js) trong khung chứa video. */
async function recorder(tabId, frameId, method, args = []) {
  const [r] = await chrome.scripting
    .executeScript({ target: { tabId, frameIds: [frameId] }, world: 'MAIN', injectImmediately: true, func: (m, a) => window.__vd?.[m]?.(...a) ?? null, args: [method, args] })
    .catch(() => []);
  return r?.result;
}

/** Bắt đầu ghi; tải lại trang trước nếu bộ ghi đã lỡ phần đầu. notify: báo cho nút trên video theo dõi và tự lưu. */
async function record({ tabId, frameId, origin, rate, extra, stay, notify }) {
  const st = await recorder(tabId, frameId, 'status');
  await loadLang();
  if (st?.drm) throw new Error(t('ovDrm'));
  // Bộ ghi của bản cũ còn trong trang không biết tự dừng → cũng phải tải lại trang.
  if (stay ? st : st?.complete && 'finished' in st) {
    await recorder(tabId, frameId, 'startRecording', [rate, true]);
    if (notify) follow(tabId, frameId, extra);
    return { started: true };
  }
  const hit = await recordAfterReload({ tabId, origin, rate });
  if (hit) follow(tabId, hit.frameId, extra);
  return { started: !!hit };
}
async function follow(tabId, frameId, extra) {
  const target = { tabId, frameIds: [frameId] };
  for (let i = 0; i < 40; i++) {
    const [r] = await chrome.scripting
      .executeScript({ target, func: (x) => (window.__vdOverlay?.recording && window.__vdOverlay.alive?.() ? (window.__vdOverlay.recording(x), 1) : document.readyState === 'loading' ? 2 : 0), args: [extra || null] })
      .catch(() => []);
    if (r?.result === 1) return;
    // Trang mở từ trước khi cài extension → chưa có script.
    if (r?.result === 0) await chrome.scripting.executeScript({ target, files: ['overlay.js'] }).catch(() => {});
    await new Promise((ok) => setTimeout(ok, 500));
  }
}

/** Tải đúng video được bấm. Trả về { say: khóa thông báo }. */
async function grab({ src, duration, videos, dub, to, popup, subs: own }, tab, frameId) {
  const blob = src;
  const g = await gather(tab);
  if (g.drm.get(frameId)) return { say: 'ovDrm' };
  const now = (a, b) => (b.time || 0) - (a.time || 0);
  if (/^https?:[^?#]*\.m3u8/i.test(src || '')) src = ''; // trình duyệt tự phát HLS: tìm playlist như thường
  const direct = /^https?:/.test(src || '');
  const ask = { src, duration, videos };
  const known = g.all.filter((x) => x.kind === 'video').sort(now).slice(0, 12);
  const hls = direct ? [] : await Promise.all(g.groups.map(async (x) => ({ url: x.url, dur: await lengthOf(x, g.playlist) })));
  let pick = chooseSource({ ...ask, hls, files: direct ? known : [], videos: direct ? 1 : 0 });
  if (!pick) {
    // Không khớp playlist nào → đọc thời lượng từng file.
    const files = await Promise.all(known.map(async (x) => ({ url: x.url, format: x.format, dur: await quick(fileLength(x.url, tab.url), 4000, 0) })));
    pick = chooseSource({ ...ask, hls, files });
  }
  const base = safeName(tab.title);
  const list = pick?.type === 'hls' && (await quick(g.playlist(pick.url), 5000, null));
  const child = list?.isMaster ? await quick(g.playlist(list.variants[0]?.url), 5000, null) : list;
  const locked = list?.encrypted || child?.encrypted;
  if (locked && !/^AES-128(?! \((?!identity))/.test(locked)) return { say: 'ovDrm' };
  if (locked || !pick) {
    // Không tải thẳng được → đề nghị ghi lại trong lúc phát, nếu trình phát dùng MediaSource.
    const st = await recorder(tab.id, frameId, 'status');
    if (st?.drm) return { say: 'ovDrm' };
    if (/^blob:/.test(blob || '') && (!st || st.hasMSE)) return popup ? { say: 'dubUseRec' } : { say: '', record: { reload: !(st?.complete && 'finished' in st) } };
    if (locked) return { say: 'ovNoWay' };
    // Không có file trực tiếp (YouTube…) → mở popup ở tab Tải về, nơi có bộ ghi và lệnh yt-dlp.
    if (popup) return { say: 'dubUseRec' };
    await chrome.storage.local.set({ popupTab: 'tabGet' });
    const opened = await quick(chrome.action.openPopup({ windowId: tab.windowId }).then(() => true), 2000, false);
    return { say: dub && opened ? 'ovRecDub' : opened ? 'ovPopup' : 'ovToolbar' };
  }
  const stash = async (data) => {
    const key = 'pl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    await chrome.storage.session.set({ [key]: data });
    return key;
  };
  const page = (name, q) => chrome.tabs.create({ url: chrome.runtime.getURL(name) + '?' + new URLSearchParams(q), index: tab.index + 1 });
  if (pick.type === 'hls') {
    const subs = (await gatherSubs(tab, g, own)).filter((s) => !s.playlist);
    const key = await stash({ inline: g.inline, subs });
    await page('downloader.html', { src: pick.url, ref: tab.url, title: tab.title, key, tab: tab.id, auto: 1, ...(dub && { to }) });
    return { say: 'ovOpened' };
  }
  const ext = [pick.format, urlExt(pick.url)].find((x) => /^(mp4|webm|m4v|mov|mkv)$/.test(x || '')) || 'mp4';
  if (!dub) {
    await downloadMedia({ url: pick.url, filename: `${base}.${ext}`, ref: tab.url, index: tab.index + 1 });
    return { say: 'ovStarted' };
  }
  const sub = pickSource(await gatherSubs(tab, g, own), to);
  if (!sub) return { say: 'tr_noSubs' };
  const vtt = await subTextOf(sub, tab, g);
  const key = await stash({ media: { url: pick.url, name: `${base}.${ext}` }, ref: tab.url, tab: tab.id, base, subs: [{ label: sub.label, lang: sub.lang, vtt }], save: [], extras: { dub: true, translate: false, to }, inline: {} });
  await page('filesave.html', { key });
  return { say: 'ovOpened' };
}

const STRINGS = ['ovDownload', 'ovDub', 'ovStart', 'ovStop', 'ovSaveDub', 'ovVoice', 'ovLooking', 'ovReload', 'ovDrm', 'ovPreparing', 'stepPack', 'ovSpeaking', 'ovWaiting', 'ovNoVoice', 'exTarget', 'settings', 'voiceBrowser', 'voiceGemini', 'tr_noSubs', 'recTitle', 'recWhy', 'recReloads', 'recGo', 'recSpeed', 'recNow', 'recKeep', 'recFinish', 'recMins', 'recWait', 'notNow'];
const overlay = {
  async init() {
    await loadLang();
    const s = await getSettings();
    return { on: s.overlay, target: s.target, voice: s.voice, duck: s.duck, targets: TARGETS, strings: Object.fromEntries(STRINGS.map((k) => [k, t(k)])) };
  },
  async set({ target, voice }) {
    await saveSettings({ ...(target && { target }), ...(voice && { voice }) });
    return true;
  },
  async settings() {
    await chrome.runtime.openOptionsPage();
    return true;
  },
  async grab(msg, tab, frameId) {
    await loadLang();
    const r = await grab(msg, tab, frameId);
    return { say: r.say && t(r.say), record: r.record };
  },
  record: ({ rate, extra }, tab, frameId, origin) => record({ tabId: tab.id, frameId, origin, rate, extra }),
  async recorded(_, tab, frameId) {
    const st = await recorder(tab.id, frameId, 'status');
    return st && { on: st.recording, finished: st.finished, drm: !!st.drm, bytes: st.sbs.reduce((a, s) => a + s.bytes, 0), video: st.video };
  },
  /** Dừng ghi và mở trang lưu. */
  async saveRecord({ subs, extra }, tab, frameId) {
    await loadLang();
    await recorder(tab.id, frameId, 'stopRecording');
    const st = await recorder(tab.id, frameId, 'status');
    if (!st?.sbs.some((s) => s.chunks)) throw new Error(t('nothingRec'));
    const g = await gather(tab);
    // Trang đã sang video khác → phụ đề đang thấy không còn là của video này.
    const own = st.moved ? [] : (await gatherSubs(tab, g, subs)).filter((s) => !s.playlist);
    const key = 'pl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    await chrome.storage.session.set({ [key]: { inline: g.inline, subs: own } });
    const q = new URLSearchParams({ tab: tab.id, frame: frameId, base: safeName((frameId === 0 && st.title) || tab.title), ref: tab.url || '', key, ...(extra?.dub && { to: extra.to }) });
    await chrome.tabs.create({ url: chrome.runtime.getURL('saver.html') + '?' + q, index: tab.index + 1 });
    return true;
  },
  /** Phụ đề của video, gom thành câu để đọc. */
  async lines({ subs, to, duration }, tab) {
    const g = await gather(tab);
    const sub = pickSource(await gatherSubs(tab, g, subs), to);
    if (!sub) throw new Error(t('tr_noSubs'));
    const cues = dedupe(parseCues(await subTextOf(sub, tab, g)));
    const segs = sentences(cues).map(({ start, end, text }) => ({ start, end, text }));
    if (!segs.length || (duration && segs[0].start > duration + 5)) throw new Error(t('tr_noSubs'));
    const { translator } = await getSettings();
    let from = await detectLang(cues.slice(0, 60).map((c) => plain(c.text)), sub.lang);
    if (translator === 'chrome') from = chromeLang(from);
    return { segs, from, translator: from === baseLang(to) ? 'none' : translator };
  },
  async translate({ lines, from, to }) {
    return translateLines(lines, { from, to, settings: await getSettings() });
  },
  /** Bộ dịch của Chrome chỉ chạy ở trang ngoài cùng → video trong iframe nhờ trang đó dịch. */
  async relay({ lines, from, to }, tab) {
    const r = await chrome.tabs.sendMessage(tab.id, { type: 'vdTranslate', lines, from, to }, { frameId: 0 });
    return r.error ? overlay.trError({ ...r.error, from, to }) : r.lines;
  },
  /** Báo đúng lý do bộ dịch của Chrome không chạy. */
  async trError({ code, detail, from, to }) {
    throw new TranslateError(code, detail || pairName(from, to));
  },
  /** Giọng Gemini cho một câu, đã tăng tốc vừa `room` giây. */
  async voice({ text, room }) {
    const { pcm, rate } = await speak(text, await getSettings(), { tries: 3 });
    const x = trim(pcm, rate);
    const y = stretch(x, fitRate(x.length / rate, room), rate);
    const u8 = new Uint8Array(y.buffer, y.byteOffset, y.byteLength);
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return { data: btoa(s), rate };
  },
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === 'overlay') {
    const run = overlay[msg.do];
    if (!run || !sender.tab) return;
    run(msg, sender.tab, sender.frameId, sender.origin).then(
      (value) => reply({ value }),
      async (e) => {
        console.warn('overlay', msg.do, e);
        await loadLang();
        reply({ error: errText(e) });
      }
    );
    return true;
  }
  if (msg?.type === 'record' && sender.url?.startsWith(chrome.runtime.getURL(''))) {
    record({ ...msg, notify: true }).then(reply, (e) => reply({ error: e.message }));
    return true;
  }
  if (msg?.type === 'downloadMedia') {
    downloadMedia(msg).then((id) => reply({ id }), (e) => reply({ error: e.message }));
    return true;
  }
  if (msg?.type === 'getMedia') {
    getTab(msg.tabId).then((items) => reply(Object.values(items).sort((a, b) => a.time - b.time)));
    return true;
  }
  if (msg?.type === 'getNav') {
    getNav(msg.tabId).then(reply);
    return true;
  }
  if (msg?.type === 'clearMedia') {
    clearTab(msg.tabId).then(() => reply(true));
    return true;
  }
});
