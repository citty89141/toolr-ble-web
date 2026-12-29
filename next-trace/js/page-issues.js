// #/issues  我的回報 (list) and #/issues/<id> (detail; staff also answer the report there).
import { h, card, note, facts, badge, pill, extLink, fmtDateTime, clear } from './ui.js';
import { issueRow } from './page-home.js';
import { MAX_PHOTOS, photoPicker, photoViewer, sendPhotos } from './photos.js';
import { isStaffMember, isIndividualIssue, ISSUE_STATUSES, statusLabel, issueReplyPatch, issueInternalPatch, assigneeLabel, INTERNAL_REF_MAX, plainError } from './logic.js';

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
  // The form fields of the cards on screen (set while drawing). Saving one card redraws the page with fresh
  // data; whatever was typed in the OTHER card and not yet saved is carried over instead of being wiped.
  let fields = {};
  let keep = {};

  async function load() {
    const i = await ctx.api.getIssue(id);
    const people = staff && i ? await ctx.api.listAssignees() : [];
    if (!i) {
      fields = {};
      clear(root).append(card('找不到這筆回報', h('p', {}, '這筆回報不存在，或你沒有權限看。'), h('a', { class: 'btn', href: '#/issues' }, '回到我的回報')));
      return;
    }
    const files = i.issue_attachments || [];
    const pics = ctx.api.canPhoto ? files.filter((a) => a.kind === 'photo') : [];
    const links = files.filter((a) => !pics.includes(a));
    const reply = [i.engineer_judgment, i.handling_method, i.judgment_remarks].filter(Boolean);
    fields = {};
    clear(root).append(...[
      h('section', { class: 'card' },
        h('div', { class: 'between' }, h('h2', {}, i.issue_phenomenon || '問題回報'),
          h('span', { class: 'row-tags' }, isIndividualIssue(i) ? pill('個人使用者') : null, badge(i.status))),
        isIndividualIssue(i) ? note('這是個人使用者從 App 送來的回報。對方只會在 App 裡看到狀態、判斷、處理方式和修正版本。') : null,
        i.fixed_in_version ? note(`這個問題已在 ${i.fixed_in_version} 修正`, 'good') : null,
        facts([
          ['車型', i.target_vehicle], ['控制器序號', i.target_sn], ['錯誤碼', (i.error_codes || []).join('、')],
          ['回報時韌體', i.reported_fw_version], ['症狀分類', i.category], ['使用情境', i.usage_scenario],
          ['回報人', i.reporter_name], ['回報時間', fmtDateTime(i.created_at_utc)], ['問題編號（內部）', i.issue_internal?.internal_ref], ['負責人（內部）', staff ? assigneeLabel(i.issue_internal?.assignee_id, people) : null],
          ['回報方式', i.entry_path === 'ble' ? '連線帶入' : '自己選'],
        ]),
        links.length ? h('ul', { class: 'links' }, links.map((a) => h('li', {}, extLink(a.url, a.name || a.url)))) : null,
        pics.length ? photoViewer(ctx.api, pics) : null,
      ),
      card('Endex 的回覆', reply.length ? reply.map((t) => h('p', {}, t)) : h('p', { class: 'muted' }, '還沒有回覆。')),
      ctx.api.canPhoto && (staff || i.reporter_id === ctx.member?.id) ? photosCard(i, pics.length) : null,
      staff ? replyCard(i) : null,
      staff ? internalCard(i, people) : null,
      staff && i.internal_notes ? notesCard(i) : null,
      h('a', { class: 'btn block', href: '#/issues' }, '回到我的回報'),
    ].filter(Boolean));
    keep = {};
  }

  // Run one action from a button: lock it, show what went wrong next to it, redraw when it worked.
  // work() resolves to { where, text, reload }: reload false = nothing was sent, nothing to redraw.
  async function run(btn, msg, where, work) {
    if (btn.disabled) return;
    btn.disabled = true;
    clear(msg);
    let done;
    try { done = await work(); } catch (e) {
      msg.append(note(`沒有存成功：${plainError(e)}`, 'warn'));
      btn.disabled = false;
      return;
    }
    if (done.reload === false) { msg.append(note(done.text)); btn.disabled = false; return; }
    // keep what is typed in the other card
    if (where !== 'note' && fields.note) keep.note = fields.note.value;
    if (where !== 'reply' && fields.reply) keep.reply = fields.reply();
    if (where !== 'internal' && fields.internal) keep.internal = fields.internal();
    flash = { where, text: done.text };
    try { await load(); } catch (e) {
      flash = null; keep = {};
      msg.append(note(`${done.text}但重新載入失敗（${plainError(e)}），請重新整理頁面。`, 'warn'));
      btn.disabled = false;
    }
  }

  // Add photos to a report that is already there (e.g. Endex asked for one). The page is not redrawn afterwards:
  // a reply being typed stays, the new photos are there the next time the report is opened.
  function photosCard(i, have) {
    let added = 0;
    const box = h('div', { 'aria-live': 'polite' });
    const send = h('button', { class: 'btn block', type: 'button', disabled: true, onclick: async () => {
      if (send.disabled) return;
      const items = [...picker.items];
      picker.clear();
      picker.input.disabled = true;
      await sendPhotos(ctx.api, i.id, items, box, { onsent: (n) => { added += n; box.append(h('p', { class: 'muted' }, '重新打開這筆回報就看得到。')); } });
      picker.input.disabled = false;
    } }, '上傳照片');
    const picker = photoPicker({ id: 'addPhotos', left: () => MAX_PHOTOS - have - added, onchange: (n) => { send.disabled = !n; } });
    return card('補照片', picker.node, box, send);
  }

  function replyCard(i) {
    const draft = keep.reply || {};
    const val = (k) => (draft[k] !== undefined ? draft[k] : i[k] || '');
    const status = h('select', { id: 'issueStatus' }, ISSUE_STATUSES.map((s) => h('option', { value: s, selected: s === (draft.status ?? i.status) }, statusLabel(s))));
    const judgment = h('textarea', { id: 'issueJudgment', rows: 3, value: val('engineer_judgment') });
    const handling = h('textarea', { id: 'issueHandling', rows: 3, value: val('handling_method') });
    const fixed = h('input', { id: 'issueFixed', type: 'text', autocomplete: 'off', placeholder: '例如 UC1.3.0（沒有就留空）', value: val('fixed_in_version') });
    const form = () => ({ status: status.value, engineer_judgment: judgment.value, handling_method: handling.value, fixed_in_version: fixed.value });
    // only the fields edited in this form (what keep.reply carries over a redraw)
    fields.reply = () => { const f = form(); const { patch = {} } = issueReplyPatch(f, i); return Object.fromEntries(Object.keys(patch).map((k) => [k, f[k]])); };
    const msg = h('div', { 'aria-live': 'polite' }, flash?.where === 'reply' ? note(flash.text, 'good') : null);
    if (flash?.where === 'reply') flash = null;
    const save = h('button', { class: 'btn primary block', type: 'button', onclick: (e) => run(e.currentTarget, msg, 'reply', async () => {
      const { changed } = await ctx.api.replyToIssue(i.id, form(), { seen: i });
      return changed.length ? { text: '已儲存，回報人現在看得到。' } : { text: '內容沒有變，沒有送出。', reload: false };
    }) }, '儲存回覆');
    return card('回覆這筆回報（Endex 員工）',
      h('p', { class: 'muted' }, '下面四項回報人都看得到。不想讓對方看到的，寫在內部筆記。'),
      h('label', { class: 'field' }, h('span', {}, '狀態'), status),
      h('label', { class: 'field' }, h('span', {}, '判斷'), judgment),
      h('label', { class: 'field' }, h('span', {}, '處理方式（要對方做什麼）'), handling),
      h('label', { class: 'field' }, h('span', {}, '修正版本'), fixed),
      msg, h('div', { class: 'actions' }, save));
  }

  // 內部處理: internal problem id (e.g. CAN-020) and assignee, table issue_internal (staff only, never the reporter)
  function internalCard(i, people) {
    const cur = i.issue_internal || {};
    const draft = keep.internal || {};
    const ref = h('input', { id: 'issueRef', type: 'text', autocomplete: 'off', maxlength: INTERNAL_REF_MAX, placeholder: '例如 CAN-020（沒有就留空）',
      value: draft.internal_ref !== undefined ? draft.internal_ref : cur.internal_ref || '' });
    const pick = draft.assignee_id !== undefined ? draft.assignee_id : cur.assignee_id || '';
    const options = [h('option', { value: '', selected: !pick }, '還沒指定')];
    for (const p of people) options.push(h('option', { value: p.id, selected: p.id === pick }, p.display_name || p.email));
    if (pick && !people.some((p) => p.id === pick)) options.push(h('option', { value: pick, selected: true }, '其他員工（維持不變）'));
    const who = h('select', { id: 'issueAssignee' }, options);
    const staffIds = people.map((p) => p.id);
    const form = () => ({ internal_ref: ref.value, assignee_id: who.value });
    fields.internal = () => { const f = form(); const { patch = {} } = issueInternalPatch(f, cur, staffIds); return Object.fromEntries(Object.keys(patch).map((k) => [k, f[k]])); };
    const msg = h('div', { 'aria-live': 'polite' }, flash?.where === 'internal' ? note(flash.text, 'good') : null);
    if (flash?.where === 'internal') flash = null;
    const save = h('button', { class: 'btn block', type: 'button', onclick: (e) => run(e.currentTarget, msg, 'internal', async () => {
      const { changed } = await ctx.api.setIssueInternal(i.id, form(), { seen: i, staffIds });
      return changed.length ? { text: '已儲存（回報人看不到）。' } : { text: '內容沒有變，沒有送出。', reload: false };
    }) }, '儲存內部處理');
    return card('內部處理（只有 Endex 員工看得到）',
      h('p', { class: 'muted' }, '對應到內部問題編號（issue log 的編號）和負責的人。回報人看不到這兩項；要讓對方知道已修正，填上面的「修正版本」。'),
      h('label', { class: 'field' }, h('span', {}, '內部問題編號'), ref),
      h('label', { class: 'field' }, h('span', {}, '負責人'), who),
      people.length <= 1 ? h('p', { class: 'muted' }, '只有管理員看得到所有員工；其他員工只能指定自己。') : null,
      msg, h('div', { class: 'actions' }, save));
  }

  function notesCard(i) {
    const body = h('textarea', { id: 'issueNote', rows: 2, placeholder: '寫一則內部筆記', value: keep.note || '' });
    fields.note = body;
    const msg = h('div', { 'aria-live': 'polite' }, flash?.where === 'note' ? note(flash.text, 'good') : null);
    if (flash?.where === 'note') flash = null;
    const add = h('button', { class: 'btn block', type: 'button', onclick: (e) => run(e.currentTarget, msg, 'note', async () => {
      await ctx.api.addIssueNote(i.id, body.value);
      return { text: '筆記已加上。' };
    }) }, '加上筆記');
    return card('內部筆記（只有 Endex 員工看得到）',
      i.internal_notes.length ? h('ul', { class: 'list plain' }, i.internal_notes.map((n) => h('li', {}, n.body, h('small', { class: 'muted' }, `　${fmtDateTime(n.created_at)}`)))) : h('p', { class: 'muted' }, '沒有筆記。'),
      h('label', { class: 'field' }, h('span', {}, '新筆記'), body), msg, h('div', { class: 'actions' }, add));
  }

  await load();
  return root;
}
