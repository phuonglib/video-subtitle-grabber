// Tải một file lớn theo từng phần, kèm Referer / cookie như trình phát.
import { allowReferer, HttpError } from './net.js';
import { t } from './i18n.js';

const STEP = 8 * 1024 * 1024;
async function part(url, start, signal) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { credentials: 'include', signal, headers: { Range: `bytes=${start}-${start + STEP - 1}` } });
      if (!r.ok) throw new HttpError(r.status, url);
      const type = (r.headers.get('content-type') || '').split(';')[0];
      if (/^text\/html/.test(type)) throw new Error(t('notVideo'));
      const buf = await r.arrayBuffer();
      const total = r.status === 206 ? +(r.headers.get('content-range') || '').match(/\/(\d+)/)?.[1] || 0 : buf.byteLength;
      return { buf, total, type, whole: r.status === 200 };
    } catch (e) {
      if (signal.aborted || i >= 3 || (e instanceof HttpError && e.status < 500 && e.status !== 429)) throw e;
      await new Promise((r) => setTimeout(r, 800 * 2 ** i));
    }
  }
}

export async function fetchFile(url, ref, { signal, onProgress }) {
  await allowReferer(url, ref);
  const parts = [];
  let got = 0, total = 0, type = 'video/mp4';
  do {
    const r = await part(url, got, signal);
    parts.push(new Blob([r.buf])); // Blob lớn được Chrome chuyển ra đĩa
    got += r.buf.byteLength;
    total = r.total || total;
    type = r.type || type;
    if (r.whole || !r.buf.byteLength) break;
    onProgress(got, total);
  } while (!total || got < total);
  if (total && got !== total) throw new Error(t('missingData', { got, want: total }));
  return new Blob(parts, { type });
}

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
  return new Promise((res, rej) =>
    chrome.downloads.download({ url, filename, saveAs: false }, (id) => (chrome.runtime.lastError ? rej(new Error(chrome.runtime.lastError.message)) : res(id)))
  );
}
