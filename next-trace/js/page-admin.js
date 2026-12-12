// #/admin  帳號管理 (active admins only; everybody else gets a plain 沒有權限 page).
// All rules live in admin-logic.js; the database is the real gatekeeper (members policies + guard trigger).
import { h, card, note, clear, pill, fmtDateTime } from './ui.js';
import { ROLE_LABEL } from './ui.js';
import { canOpenAdmin } from './logic.js';
import { ROLES, STATUS_TEXT, splitMembers, buildApproval, cleanScope, usesScope, SELF_MESSAGE } from './admin-logic.js';

const INDIVIDUAL_HINT = '個人使用者：直接向 Endex 買產品的消費者，不屬於任何客戶，只看得到自己上傳的錄製資料。';

export function noPermissionPage() {
  return card('沒有權限', h('p', {}, '這個頁面只有管理員可以使用。'), h('a', { class: 'btn', href: '#/' }, '回首頁'));
}

export async function adminPage(ctx) {
  if (!canOpenAdmin(ctx.member)) return noPermissionPage();
  const { api, member } = ctx;
  const root = h('div', { class: 'stack' });
  const msg = h('div', { role: 'status', 'aria-live': 'polite' });
  const body = h('div', { class: 'stack' });
  root.append(card('帳號管理', h('p', { class: 'muted' }, '核准新註冊的人、設定角色與可看的客戶、停用帳號。你自己的帳號不能在這裡改。'), msg), body);

  const say = (text, kind = '') => { clear(msg).append(text ? note(text, kind) : ''); };

  async function reload() {
    const [members, customers, missing] = await Promise.all([
      api.listMembers(), api.listCustomerNames(), api.listControllersMissingProductLine(),
    ]);
    const { pending, others } = splitMembers(members);
    clear(body).append(pendingCard(pending), allCard(others), missingCard(missing));
    function pendingCard(list) {
      return card(`等待核准（${list.length}）`,
        list.length ? h('ul', { class: 'list plain' }, list.map((m) => pendingRow(m))) : h('p', { class: 'muted' }, '目前沒有人在等待核准。'));
    }
    function pendingRow(m) {
      const role = h('select', { 'aria-label': '角色' }, ROLES.map((r) => h('option', { value: r, selected: r === 'customer' }, ROLE_LABEL[r])));
      const picker = scopePicker(customers, []);
      const scopeBox = h('div', {}, h('p', { class: 'muted' }, '客戶可以看到哪些客戶的資料（名稱要和出貨資料一字不差）：'), picker.node);
      const indHint = h('p', { class: 'muted' }, INDIVIDUAL_HINT);
      const sync = () => { scopeBox.hidden = !usesScope(role.value); indHint.hidden = role.value !== 'individual'; };
      role.addEventListener('change', sync); sync();
      const approve = h('button', { class: 'btn primary small', type: 'button', onclick: (e) => run(e.currentTarget, async () => {
        const want = buildApproval({ role: role.value, picked: picker.picked(), extra: picker.extra() });
        await api.approveMember(m.id, want);
        say(`已核准 ${m.email}（${ROLE_LABEL[role.value]}）。`, 'good');
      }) }, '核准');
      const reject = h('button', { class: 'btn small', type: 'button', onclick: (e) => run(e.currentTarget, async () => {
        await api.rejectMember(m.id);
        say(`已拒絕 ${m.email}。`);
      }) }, '拒絕');
      return h('li', { class: 'member' },
        h('p', {}, h('strong', {}, m.email)),
        h('p', { class: 'muted' }, [m.display_name, `第一次登入：${fmtDateTime(m.created_at) || '不明'}`].filter(Boolean).join('　')),
        h('label', { class: 'field' }, h('span', {}, '核准為'), role), scopeBox, indHint,
        h('div', { class: 'actions' }, approve, reject));
    }

    function allCard(list) {
      const rows = list.map((m) => memberRow(m, m.id === member.id));
      return card(`全部帳號（${list.length}）`,
        rows.length ? h('ul', { class: 'list plain' }, rows) : h('p', { class: 'muted' }, '沒有其他帳號。'));
    }
    function memberRow(m, isSelf) {
      const scopeText = m.role === 'customer' ? (cleanScope(m.customer_scope).join('、') || '（沒有指定客戶）')
        : m.role === 'individual' ? '只有自己的錄製資料' : '全部客戶';
      const flag = h('input', { type: 'checkbox', checked: !!m.can_write_vehicle, disabled: isSelf, onchange: (e) => {
        const on = e.currentTarget.checked;   // read now: currentTarget is gone after the first await
        return run(e.currentTarget, async () => {
          await api.changeMember(m.id, { can_write_vehicle: on });
          say(`${m.email}：「可寫入車輛」已${on ? '開啟' : '關閉'}。`, 'good');
        });
      } });
      const toggleStatus = m.status === 'active'
        ? h('button', { class: 'btn small', type: 'button', disabled: isSelf, onclick: (e) => run(e.currentTarget, async () => {
          await api.changeMember(m.id, { status: 'disabled' }); say(`已停用 ${m.email}。`);
        }) }, '停用')
        : h('button', { class: 'btn small', type: 'button', onclick: (e) => run(e.currentTarget, async () => {
          await api.changeMember(m.id, { status: 'active' }); say(`已重新啟用 ${m.email}。`, 'good');
        }) }, m.status === 'rejected' ? '改為核准' : '重新啟用');

      // edit role / scope in place
      const role = h('select', { 'aria-label': '角色' }, ROLES.map((r) => h('option', { value: r, selected: r === m.role }, ROLE_LABEL[r])));
      const picker = scopePicker(customers, cleanScope(m.customer_scope));
      const scopeBox = h('div', {}, picker.node);
      const indHint = h('p', { class: 'muted' }, INDIVIDUAL_HINT);
      const sync = () => { scopeBox.hidden = !usesScope(role.value); indHint.hidden = role.value !== 'individual'; };
      role.addEventListener('change', sync); sync();
      const save = h('button', { class: 'btn small', type: 'button', onclick: (e) => run(e.currentTarget, async () => {
        await api.changeMember(m.id, { role: role.value, customer_scope: cleanScope([...picker.picked(), ...picker.extra().split(/[,，、\n]/)]) });
        say(`已更新 ${m.email}。`, 'good');
      }) }, '儲存');

      return h('li', { class: 'member' },
        h('p', {}, h('strong', {}, m.email), '　', pill(ROLE_LABEL[m.role] || m.role), ' ', pill(STATUS_TEXT[m.status] || m.status, m.status === 'active' ? 'good' : m.status === 'pending' ? '' : 'warn')),
        h('p', { class: 'muted' }, [m.display_name, `可看：${scopeText}`].filter(Boolean).join('　')),
        isSelf ? note(SELF_MESSAGE.replace('（資料庫不允許）', '')) : null,
        h('label', { class: 'check' }, flag, ' 可寫入車輛（參數、燒錄）'),
        h('div', { class: 'actions' }, toggleStatus),
        isSelf ? null : h('details', {}, h('summary', {}, '改角色／客戶範圍'),
          h('label', { class: 'field' }, h('span', {}, '角色'), role), scopeBox, indHint, h('div', { class: 'actions' }, save)));
    }
  }

  /** Run one admin action: disable the control, show the database's answer in words, redraw. */
  async function run(btn, fn) {
    if (btn) btn.disabled = true;
    say('');
    try { await fn(); } catch (e) { say(e.message || String(e), 'warn'); }
    try { await reload(); } catch (e) { say(`重新讀取失敗：${e.message}`, 'warn'); }
  }

  await reload();
  return root;
}

/** Checkboxes of the known customer names + a free-text box for a name that is not in the list. */
function scopePicker(names, selected) {
  const all = [...new Set([...names, ...selected])];
  const boxes = all.map((n) => h('input', { type: 'checkbox', value: n, checked: selected.includes(n) }));
  const extra = h('input', { type: 'text', placeholder: '不在清單裡的客戶名稱（多個用逗號分隔）', autocomplete: 'off', 'aria-label': '其他客戶名稱' });
  const node = h('div', { class: 'scope' },
    all.length ? boxes.map((b) => h('label', { class: 'check' }, b, ' ', b.value)) : h('p', { class: 'muted' }, '目前沒有出貨資料可選。'),
    extra);
  return { node, picked: () => boxes.filter((b) => b.checked).map((b) => b.value), extra: () => extra.value };
}

/** 待補資料: controller rows whose product line is unknown (read only). Used on the admin and home pages. */
export function missingCard(rows) {
  if (!rows || !rows.length) return card('待補資料', h('p', { class: 'muted' }, '沒有產品線不明的控制器。'));
  return card(`待補資料（產品線不明的控制器 ${rows.length} 筆）`,
    h('p', { class: 'muted' }, '這些控制器還沒有硬體識別（SIG）或產品線，之後請在資料庫補上。這裡只能看，不能改。'),
    h('ul', { class: 'list plain' }, rows.slice(0, 50).map((r) => h('li', {},
      h('strong', {}, `${r.customer}　${r.vehicle_model}`),
      h('small', { class: 'muted' }, `　出貨 ${r.ship_date || '不明'}　${r.model || r.part_no || ''}　序號 ${r.sn_start || ''}～${r.sn_end || ''}　硬體 ${r.hw_version || '未填'}`)))),
    rows.length > 50 ? h('p', { class: 'muted' }, `只顯示前 50 筆，還有 ${rows.length - 50} 筆。`) : null);
}
