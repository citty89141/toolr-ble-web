// Entry point: hash router + sign-in states + demo banner.
import { config } from './config.js';
import { createApi } from './api.js';
import { parseRoute, canOpenAdmin, canUseTrace, pageTitle, plainError, SIGN_IN_TITLE } from './logic.js';
import { h, card, note, clear, ROLE_LABEL } from './ui.js';
import { homePage } from './page-home.js';
import { vehiclePage } from './page-vehicle.js';
import { reportPage } from './page-report.js';
import { issuesPage } from './page-issues.js';
import { adminPage } from './page-admin.js';
import { recordingsPage } from './page-recordings.js';

const el = { banner: document.getElementById('banner'), head: document.getElementById('head'), main: document.getElementById('app') };
let api, renderToken = 0;

const ROUTES = { '': homePage, v: vehiclePage, report: reportPage, issues: issuesPage, recordings: recordingsPage, admin: adminPage };

async function render() {
  const token = ++renderToken;
  const member = await api.getMember().catch(() => null);
  if (token !== renderToken) return;
  drawBanner();
  drawHeader(member);
  let node;
  try {
    node = gate(member) || (await (ROUTES[parseRoute(location.hash).parts[0] || ''] || homePage)({ api, member, go: (hash) => { location.hash = hash; } }, parseRoute(location.hash)));
  } catch (e) {
    node = card('發生錯誤', h('p', {}, plainError(e, '頁面沒有載入成功，請重新整理再試一次。')), h('a', { class: 'btn', href: '#/' }, '回首頁'));
  }
  if (token !== renderToken) return; // a newer render started
  clear(el.main).append(node);
  window.scrollTo(0, 0);
}

/** Sign-in states. Returns a page node when the person may not use the app yet. */
function gate(m) {
  const out = h('button', { class: 'btn', type: 'button', onclick: () => api.signOut().then(render) }, '登出');
  if (!m) {
    // Shared sign-in with the ToolR App: who this is is not known yet, so nothing here names the site
    return card(SIGN_IN_TITLE, h('p', {}, '請用 Google 帳號登入。'),
      api.authError ? note('登入沒有成功，請再試一次。', 'warn') : null,
      h('button', { class: 'btn primary block', type: 'button', onclick: () => api.signIn().then(render) }, '用 Google 帳號登入'));
  }
  if (m.status === 'pending') {
    return card('等待核准', h('p', {}, '你的帳號還在等待 Endex 核准，核准後才能使用。'),
      h('p', {}, '目前登入的信箱：', h('strong', {}, m.email)), h('p', { class: 'muted' }, '如果信箱不對，請登出後用正確的 Google 帳號重新登入。'), out);
  }
  if (m.status !== 'active') {
    return card(m.status === 'rejected' ? '未通過' : '帳號已停用',
      h('p', {}, m.status === 'rejected' ? '你的申請沒有通過。' : '這個帳號已經停用。'),
      h('p', {}, '如果你覺得不對，請聯絡 Endex。', h('br'), '目前登入的信箱：', h('strong', {}, m.email)), out);
  }
  // Not for this account (個人使用者, or a role this site does not know): nothing of the site is shown or named
  if (!canUseTrace(m)) {
    return card('這個帳號不能使用這個頁面',
      h('p', {}, '目前登入的信箱：', h('strong', {}, m.email)),
      h('p', { class: 'muted' }, '如果信箱不對，請登出後用正確的 Google 帳號重新登入。'), out);
  }
  return null;
}

function drawBanner() {
  clear(el.banner);
  if (!api.isDemo) return;
  const d = api.demo;
  const sel = h('select', { 'aria-label': '示範身分', onchange: (e) => d.setRole(e.target.value) },
    d.roles.map((r) => h('option', { value: r.key, selected: r.key === d.getRole() }, r.label)));
  el.banner.append(h('div', { class: 'demo' },
    h('strong', {}, '示範模式：以下是假資料'),
    h('label', {}, '身分　', sel),
    h('button', { class: 'btn small', type: 'button', onclick: () => d.resetData() }, '重置資料')));
}

function drawHeader(m) {
  // Only staff and customers see the site's name and menu. Signed out, pending, rejected, disabled, 個人使用者 or an
  // unknown role: just 'ENDEX' (gate() shows the only card)
  document.title = pageTitle(m, parseRoute(location.hash).parts[0] || '');
  const bar = h('div', { class: 'bar' },
    h('a', { class: 'brand', href: '#/' }, h('small', {}, 'ENDEX'), canUseTrace(m) ? '車輛履歷' : null),
    canUseTrace(m) ? h('div', { class: 'who' },
      h('span', {}, `${m.display_name || m.email}　${ROLE_LABEL[m.role] || m.role}`),
      h('button', { class: 'btn small', type: 'button', onclick: () => api.signOut().then(render) }, '登出')) : null);
  const nav = canUseTrace(m) ? h('nav', {}, h('a', { href: '#/' }, '查車'), h('a', { href: '#/report' }, '回報問題'), h('a', { href: '#/issues' }, '我的回報'),
    h('a', { href: '#/recordings' }, '錄製紀錄'), canOpenAdmin(m) ? h('a', { href: '#/admin' }, '帳號管理') : null) : null;
  // (Element.append(null) writes the text "null": only real nodes go in)
  clear(el.head).append(...[bar, nav].filter(Boolean));
}

async function boot() {
  try {
    api = await createApi({ config, search: location.search, storage: window.sessionStorage, loc: location, history });
  } catch (e) {
    clear(el.main).append(card('無法啟動', h('p', {}, `載入失敗：${plainError(e, '請檢查網路後重新整理頁面。')}`)));
    return;
  }
  if (api.isDemo) {
    // Helpers for manual testing from the browser console.
    window.traceDemo = {
      setRole: (k) => api.demo.setRole(k), getRole: () => api.demo.getRole(), roles: api.demo.roles.map((r) => r.key),
      reset: () => api.demo.resetData(), api,
    };
    api.demo.onChange(render);
  }
  window.addEventListener('hashchange', render);
  await render();
}
boot();
