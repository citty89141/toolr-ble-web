// Tiny DOM helpers. Data is only ever put into the page with textContent / text nodes
// (never innerHTML), and links are only created for https URLs.
import { isHttps, statusLabel } from './logic.js';

/** h('div', { class: 'card', onclick: fn }, 'text', childNode, ...) */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  add(el, kids);
  return el;
}
export function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
export const clear = (el) => { el.replaceChildren(); return el; };

/** A link to an external https URL (opens in a new tab); anything else becomes plain text. */
export function extLink(url, label) {
  if (!isHttps(url)) return h('span', {}, label || '');
  return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, label || url);
}
export const card = (title, ...kids) => h('section', { class: 'card' }, title ? h('h2', {}, title) : null, ...kids);
export const note = (text, kind = '') => h('p', { class: `note ${kind}`.trim() }, text);

/** Label/value rows. rows: [[label, value], ...] (empty values are skipped) */
export function facts(rows) {
  const dl = h('dl', { class: 'facts' });
  for (const [k, v] of rows) {
    if (v == null || v === '') continue;
    dl.append(h('dt', {}, k), h('dd', {}, v));
  }
  return dl;
}
export const badge = (status) => h('span', { class: `badge s-${status}` }, statusLabel(status));
export const pill = (text, kind = '') => h('span', { class: `pill ${kind}`.trim() }, text);

export function fmtDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const LINK_LABELS = [
  ['fw_update_download_url', '韌體（OTA 加密檔）'],
  ['fw_production_download_url', '韌體（完整檔，產線燒錄用，僅 Endex 內部）'],
  ['parameter_download_url', '參數檔'],
  ['hardware_download_url', '硬體資料'],
];
/** A link column of a release / known-issue row. The full firmware link is only ever in the
 *  staff-only side object (version_release_internal); customers' rows do not have it at all. */
export function linkOf(rel, key) {
  return key === 'fw_production_download_url' ? rel?.version_release_internal?.fw_production_download_url : rel?.[key];
}
/** Download links of a release / known-issue row. */
export function downloadLinks(rel) {
  const items = LINK_LABELS.filter(([k]) => isHttps(linkOf(rel, k))).map(([k, label]) => h('li', {}, extLink(linkOf(rel, k), label)));
  return items.length ? h('ul', { class: 'links' }, items) : h('p', { class: 'muted' }, '目前沒有可下載的檔案連結。');
}

export const ROLE_LABEL = { admin: '管理員', endex: 'Endex 員工', customer: '客戶', individual: '個人使用者' };
