// #/issues  我的回報 (list) and #/issues/<id> (detail; staff also answer the report there).
import { h, card, note, facts, badge, pill, extLink, fmtDateTime, clear } from './ui.js';
import { issueRow } from './page-home.js';
import { isStaffMember, isIndividualIssue, ISSUE_STATUSES, statusLabel } from './logic.js';

export async function issuesPage(ctx, route) {
  const id = route.parts[1];
  return id ? detailPage(ctx, id) : listPage(ctx);
}

async function listPage(ctx) {
  const all = await ctx.api.listMyIssues({});
  const myId = ctx.member?.id;
  const mine = all.filter((i) => i.reporter_id === myId);
  const others = all.filter((i) => i.reporter_id !== myId);
  const row = (i) => issueRow(i, { who: true });
  return h('div', { class: 'stack' },
    card('我的回報', mine.length ? h('ul', { class: 'list' }, mine.map((i) => issueRow(i))) : h('p', { class: 'muted' }, '你還沒有送出過回報。'),
      h('a', { class: 'btn primary block', href: '#/report' }, '回報新的問題')),
    others.length ? card(ctx.member.role === 'customer' ? '同公司同事的回報' : '其他人的回報', h('ul', { class: 'list' }, others.map(row))) : null,
  );
}

async function detailPage(ctx, id) {
  const root = h('div', { class: 'stack' });
  const staff = isStaffMember(ctx.member);
  let flash = null;   // message shown once after a save

  async function load() {
    const i = await ctx.api.getIssue(id);
    if (!i) {
      clear(root).append(card('找不到這筆回報', h('p', {}, '這筆回報不存在，或你沒有權限看。'), h('a', { class: 'btn', href: '#/issues' }, '回到我的回報')));
      return;
    }
    const reply = [i.engineer_judgment, i.handling_method, i.judgment_remarks].filter(Boolean);
    clear(root).append(...[
      h('section', { class: 'card' },
        h('div', { class: 'between' }, h('h2', {}, i.issue_phenomenon || '問題回報'),
          h('span', { class: 'row-tags' }, isIndividualIssue(i) ? pill('個人使用者') : null, badge(i.status))),
        isIndividualIssue(i) ? note('這是個人使用者從 App 送來的回報。對方只會在 App 裡看到狀態、判斷、處理方式和修正版本。') : null,
        i.fixed_in_version ? note(`這個問題已在 ${i.fixed_in_version} 修正`, 'good') : null,
        facts([
          ['車型', i.target_vehicle], ['控制器序號', i.target_sn], ['錯誤碼', (i.error_codes || []).join('、')],
          ['回報時韌體', i.reported_fw_version], ['症狀分類', i.category], ['使用情境', i.usage_scenario],
          ['回報人', i.reporter_name], ['回報時間', fmtDateTime(i.created_at_utc)], ['問題編號（內部）', i.issue_internal?.internal_ref],
          ['回報方式', i.entry_path === 'ble' ? '連線帶入' : '自己選'],
        ]),
        (i.issue_attachments || []).length ? h('ul', { class: 'links' }, i.issue_attachments.map((a) => h('li', {}, extLink(a.url, a.name || a.url)))) : null,
      ),
      card('Endex 的回覆', reply.length ? reply.map((t) => h('p', {}, t)) : h('p', { class: 'muted' }, '還沒有回覆。')),
      staff ? replyCard(i) : null,
      i.internal_notes ? notesCard(i) : null,
      h('a', { class: 'btn block', href: '#/issues' }, '回到我的回報'),
    ].filter(Boolean));
  }

  // Run one action from a button: lock it, show what went wrong next to it, redraw when it worked.
  async function run(btn, msg, work) {
    btn.disabled = true;
    clear(msg);
    try { flash = await work(); await load(); } catch (e) { msg.append(note(`沒有存成功：${e.message}`, 'warn')); btn.disabled = false; }
  }

  function replyCard(i) {
    const status = h('select', { id: 'issueStatus' }, ISSUE_STATUSES.map((s) => h('option', { value: s, selected: s === i.status }, statusLabel(s))));
    const judgment = h('textarea', { id: 'issueJudgment', rows: 3, value: i.engineer_judgment || '' });
    const handling = h('textarea', { id: 'issueHandling', rows: 3, value: i.handling_method || '' });
    const fixed = h('input', { id: 'issueFixed', type: 'text', autocomplete: 'off', placeholder: '例如 UC1.3.0（沒有就留空）', value: i.fixed_in_version || '' });
    const msg = h('div', { 'aria-live': 'polite' }, flash?.where === 'reply' ? note(flash.text, 'good') : null);
    if (flash?.where === 'reply') flash = null;
    const save = h('button', { class: 'btn primary block', type: 'button', onclick: (e) => run(e.currentTarget, msg, async () => {
      const { changed } = await ctx.api.replyToIssue(i.id, {
        status: status.value, engineer_judgment: judgment.value, handling_method: handling.value, fixed_in_version: fixed.value,
      });
      return { where: 'reply', text: changed.length ? '已儲存，回報人現在看得到。' : '內容沒有變，沒有送出。' };
    }) }, '儲存回覆');
    return card('回覆這筆回報（Endex 員工）',
      h('p', { class: 'muted' }, '下面四項回報人都看得到。不想讓對方看到的，寫在內部筆記。'),
      h('label', { class: 'field' }, h('span', {}, '狀態'), status),
      h('label', { class: 'field' }, h('span', {}, '判斷'), judgment),
      h('label', { class: 'field' }, h('span', {}, '處理方式（要對方做什麼）'), handling),
      h('label', { class: 'field' }, h('span', {}, '修正版本'), fixed),
      msg, h('div', { class: 'actions' }, save));
  }

  function notesCard(i) {
    const body = h('textarea', { id: 'issueNote', rows: 2, placeholder: '寫一則內部筆記' });
    const msg = h('div', { 'aria-live': 'polite' }, flash?.where === 'note' ? note(flash.text, 'good') : null);
    if (flash?.where === 'note') flash = null;
    const add = h('button', { class: 'btn block', type: 'button', onclick: (e) => run(e.currentTarget, msg, async () => {
      await ctx.api.addIssueNote(i.id, body.value);
      return { where: 'note', text: '筆記已加上。' };
    }) }, '加上筆記');
    return card('內部筆記（只有 Endex 員工看得到）',
      i.internal_notes.length ? h('ul', { class: 'list plain' }, i.internal_notes.map((n) => h('li', {}, n.body, h('small', { class: 'muted' }, `　${fmtDateTime(n.created_at)}`)))) : h('p', { class: 'muted' }, '沒有筆記。'),
      h('label', { class: 'field' }, h('span', {}, '新筆記'), body), msg, h('div', { class: 'actions' }, add));
  }

  await load();
  return root;
}
