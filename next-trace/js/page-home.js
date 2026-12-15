// #/  查車 : one search box + the person's recent reports.
import { h, card, note, badge, pill, clear } from './ui.js';
import { normalizeSerial, isStaffMember, isIndividualIssue, plainError } from './logic.js';
import { missingCard } from './page-admin.js';

/** who: also show who sent it (the lists of other people's reports). */
export function issueRow(i, { who = false } = {}) {
  return h('li', {}, h('a', { class: 'row', href: `#/issues/${encodeURIComponent(i.id)}` },
    h('span', { class: 'row-main' },
      h('strong', {}, i.issue_phenomenon || i.category || '（未填寫）'),
      h('small', {}, [who && i.reporter_name, i.target_vehicle, i.target_sn].filter(Boolean).join('　'))),
    h('span', { class: 'row-tags' }, isIndividualIssue(i) ? pill('個人使用者') : null, badge(i.status))));
}

export async function homePage(ctx) {
  const { api } = ctx;
  const input = h('input', {
    id: 'sn', name: 'sn', type: 'text', placeholder: '輸入控制器序號', autocomplete: 'off', autocapitalize: 'off',
    autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search', 'aria-label': '控制器序號',
  });
  const result = h('div', { 'aria-live': 'polite' });
  const form = h('form', { class: 'search' }, input, h('button', { class: 'btn primary', type: 'submit' }, '查詢'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const sn = normalizeSerial(input.value);
    clear(result);
    if (!sn) { result.append(note('請先輸入序號。', 'warn')); return; }
    result.append(note('查詢中…'));
    try {
      const rows = await api.lookupSerial(sn);
      if (rows.length) { ctx.go(`#/v/${encodeURIComponent(sn)}`); return; }
      // not a label serial: maybe the one the controller itself reports (a registered vehicle)
      const label = await api.labelOfDevice(sn);
      if (label) { ctx.go(`#/v/${encodeURIComponent(label)}`); return; }
      clear(result).append(notFound(sn));
    } catch (err) {
      clear(result).append(note(`查詢失敗：${plainError(err)}`, 'warn'));
    }
  });

  const mine = await api.listMyIssues({ onlyMine: true, limit: 5 });
  const missing = isStaffMember(ctx.member) ? await api.listControllersMissingProductLine() : null;
  return h('div', { class: 'stack' },
    card('查車', h('p', { class: 'muted' }, '輸入貼在控制器上的序號，就能看到這台車的出貨、組成與版本。'), form, result),
    card('我最近的回報',
      mine.length ? h('ul', { class: 'list' }, mine.map(issueRow)) : h('p', { class: 'muted' }, '你還沒有送出過回報。'),
      h('p', {}, h('a', { href: '#/issues' }, '看全部回報')),
    ),
    missing ? missingCard(missing) : null,
  );
}

function notFound(sn) {
  return h('div', { class: 'notfound' },
    h('p', {}, h('strong', {}, `找不到序號「${sn}」`)),
    h('p', { class: 'muted' }, '請檢查：'),
    h('ul', {},
      h('li', {}, '序號有沒有多打或少打一個字，英文字母要和貼紙一樣（大小寫視為不同）。'),
      h('li', {}, '要輸入的是「控制器」的序號，不是電池、馬達或顯示器的序號。'),
      h('li', {}, '這台車可能不屬於你的帳號可以看的客戶。'),
      h('li', {}, '剛出貨的車，資料可能還沒登錄，請聯絡 Endex。')),
    h('p', {}, h('a', { class: 'btn', href: '#/report' }, '找不到也可以直接回報問題')),
  );
}
