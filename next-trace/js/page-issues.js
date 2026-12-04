// #/issues  我的回報 (list) and #/issues/<id> (detail).
import { h, card, note, facts, badge, extLink, fmtDateTime } from './ui.js';
import { issueRow } from './page-home.js';

export async function issuesPage(ctx, route) {
  const id = route.parts[1];
  return id ? detailPage(ctx, id) : listPage(ctx);
}

async function listPage(ctx) {
  const all = await ctx.api.listMyIssues({});
  const myId = ctx.member?.id;
  const mine = all.filter((i) => i.reporter_id === myId);
  const others = all.filter((i) => i.reporter_id !== myId);
  return h('div', { class: 'stack' },
    card('我的回報', mine.length ? h('ul', { class: 'list' }, mine.map(issueRow)) : h('p', { class: 'muted' }, '你還沒有送出過回報。'),
      h('a', { class: 'btn primary block', href: '#/report' }, '回報新的問題')),
    others.length ? card(ctx.member.role === 'customer' ? '同公司同事的回報' : '其他人的回報', h('ul', { class: 'list' }, others.map(issueRow))) : null,
  );
}

async function detailPage(ctx, id) {
  const i = await ctx.api.getIssue(id);
  if (!i) return card('找不到這筆回報', h('p', {}, '這筆回報不存在，或你沒有權限看。'), h('a', { class: 'btn', href: '#/issues' }, '回到我的回報'));
  const reply = [i.engineer_judgment, i.handling_method, i.judgment_remarks].filter(Boolean);
  return h('div', { class: 'stack' },
    h('section', { class: 'card' },
      h('div', { class: 'between' }, h('h2', {}, i.issue_phenomenon || '問題回報'), badge(i.status)),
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
    i.internal_notes ? card('內部筆記（只有 Endex 員工看得到）',
      i.internal_notes.length ? h('ul', { class: 'list plain' }, i.internal_notes.map((n) => h('li', {}, n.body, h('small', { class: 'muted' }, `　${fmtDateTime(n.created_at)}`)))) : h('p', { class: 'muted' }, '沒有筆記。')) : null,
    h('a', { class: 'btn block', href: '#/issues' }, '回到我的回報'),
  );
}
