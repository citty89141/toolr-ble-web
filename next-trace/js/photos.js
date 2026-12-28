// Photos of a report. The page makes each one smaller first (a JPEG, at most MAX_SIDE on the long side: that also
// drops what the camera wrote into it, the place included), then sends it to the upload script with the person's own
// sign-in (toolsb app/tools/drive-upload.gs, actions issuephoto / issuephotoget). The script and the database decide
// who may add and who may look.
import { h, clear, note } from './ui.js';
import { plainError } from './logic.js';

export const MAX_PHOTOS = 10;
const MAX_SIDE = 2000;
const QUALITY = 0.85;

/** A name of its own per photo, made once: a retry sends the same name, so nothing is stored twice. */
export function photoName(random = (a) => globalThis.crypto.getRandomValues(a)) {
  return `photo_${[...random(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('')}.jpg`;
}

/** width x height scaled to at most max on the long side, never up */
export function fitSize(w, hgt, max = MAX_SIDE) {
  const k = Math.min(1, max / Math.max(w, hgt));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(hgt * k)) };
}

/** The chosen file as a smaller JPEG Blob. */
export async function shrinkPhoto(file) {
  const bad = () => new Error(`「${file.name || '照片'}」讀不出來，請換一張（JPEG 或 PNG）。`);
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw bad(); }
  const s = fitSize(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = s.w; c.height = s.h;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';                      // a transparent PNG would turn black
  g.fillRect(0, 0, s.w, s.h);
  g.drawImage(bmp, 0, 0, s.w, s.h);
  bmp.close?.();
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', QUALITY));
  if (!blob) throw bad();
  return blob;
}

export async function toBase64(blob) {
  const b = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(data, mime) {
  return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mime });
}

const SCRIPT_ERR = {
  auth: '登入已經過期，請重新整理頁面再登入一次。', member: '這個帳號還不能使用，請聯絡 Endex。',
  issue: '只有回報的人和 Endex 員工可以加照片。', big: '這張照片太大。', many: `一筆回報最多 ${MAX_PHOTOS} 張照片。`,
  data: '照片內容不正確，請換一張。', nofile: '找不到這張照片（可能已經被刪除）。', refused: '沒有權限（資料庫拒絕）。',
  action: '雲端的上傳程式還是舊版，暫時不能傳照片。',
};

/** One request to the upload script. Resolves to its answer; every failure is a plain Chinese sentence. */
export async function callScript(url, body, { timeoutMs = 90000, fetch: f = globalThis.fetch } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let j;
  try {
    // text/plain: a simple request, the script cannot answer a CORS preflight
    const r = await f(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: ctl.signal });
    j = await r.json();
  } catch (e) {
    if (ctl.signal.aborted) throw new Error('等太久沒有回應，請再試一次。');
    throw new Error(e instanceof SyntaxError ? '雲端沒有正常回應，請稍後再試。' : '連不上伺服器，請檢查網路後再試一次。');
  } finally { clearTimeout(timer); }
  if (!j?.ok) throw new Error(SCRIPT_ERR[j?.error] || '照片沒有存成功，請稍後再試。');
  return j;
}

/**
 * Choose photos: { node, items, clear() }. items: [{ name, file }]. left(): how many more may be added.
 * The files are only read when they are sent.
 */
export function photoPicker({ id = 'photos', left = () => MAX_PHOTOS, onchange = () => {} } = {}) {
  const items = [];
  const list = h('ul', { class: 'list plain' });
  const count = h('p', { class: 'muted' });
  const msg = h('div', { role: 'alert' });
  const input = h('input', { id, type: 'file', accept: 'image/*', multiple: true });
  const draw = () => {
    count.textContent = items.length ? `已選 ${items.length} 張：` : '';
    clear(list).append(...items.map((it) => h('li', { class: 'between' }, h('span', {}, it.file.name || '照片'),
      h('button', { class: 'btn small', type: 'button', onclick: () => { items.splice(items.indexOf(it), 1); clear(msg); draw(); } }, '拿掉'))));
    onchange(items.length);
  };
  input.addEventListener('change', () => {
    clear(msg);
    for (const file of input.files || []) {
      if (items.length >= left()) { msg.append(note(`一筆回報最多 ${MAX_PHOTOS} 張照片，多的沒有加進來。`, 'warn')); break; }
      items.push({ name: photoName(), file });
    }
    input.value = '';        // the same file can be chosen again after 拿掉
    draw();
  });
  return {
    items, input,
    node: h('div', { class: 'field' }, h('label', { for: id }, '照片（選填）'), input, msg, count, list),
    clear() { items.length = 0; clear(msg); draw(); },
  };
}

/**
 * Send items one after the other, showing the progress in box. What failed stays and gets a button to try again.
 * Resolves to the number sent in this round.
 */
export async function sendPhotos(api, issueId, items, box, { shrink = shrinkPhoto, onsent = () => {} } = {}) {
  const todo = [...items];
  const failed = [];
  let sent = 0, why = '';
  for (const [k, it] of todo.entries()) {
    clear(box).append(note(`正在上傳照片 ${k + 1}／${todo.length}，請不要關掉這個頁面。`));
    try {
      it.blob ||= await shrink(it.file);
      await api.uploadIssuePhoto(issueId, { name: it.name, blob: it.blob });
      sent++;
    } catch (e) { failed.push(it); why ||= plainError(e); }
  }
  clear(box);
  if (sent) box.append(note(`${sent} 張照片已上傳。`, 'good'));
  if (failed.length) {
    const again = h('button', { class: 'btn block', type: 'button', onclick: () => { if (again.disabled) return; again.disabled = true; sendPhotos(api, issueId, failed, box, { shrink, onsent }); } }, '再試一次');
    box.append(note(`${failed.length} 張照片沒有上傳成功：${why}`, 'warn'), again);
  }
  if (sent) onsent(sent);
  return sent;
}

/** The photos of a report, fetched only when asked for (each takes a few seconds). */
export function photoViewer(api, photos) {
  const box = h('div', { class: 'photos', 'aria-live': 'polite' });
  const btn = h('button', { class: 'btn block', type: 'button', onclick: async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    clear(box);
    let bad = 0;
    for (const [k, p] of photos.entries()) {
      const wait = h('p', { class: 'muted' }, `載入照片 ${k + 1}／${photos.length}…`);
      box.append(wait);
      try {
        const url = URL.createObjectURL(await api.loadIssuePhoto(p));
        wait.replaceChildren(h('a', { href: url, target: '_blank' }, h('img', { src: url, alt: `照片 ${k + 1}`, loading: 'lazy' })));
      } catch (e) { bad++; wait.replaceChildren(note(`照片 ${k + 1}：${plainError(e)}`, 'warn')); }
    }
    btn.disabled = false;
    btn.hidden = !bad;
    if (bad) btn.textContent = '重新載入照片';
  } }, `看照片（${photos.length} 張）`);
  return h('div', {}, btn, box);
}
