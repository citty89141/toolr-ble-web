// #/recordings  錄製紀錄: the ride recordings uploaded from the ToolR App (index only; the files stay in Google Drive).
//   staff (admin / endex): every recording, grouped 客戶 / 個人使用者 / Endex / 舊檔 -> uploader -> vehicle.
//   customer: only what the database returns (their own company), and only customer-company groups.
// Opening or downloading a file is not offered yet (the files are private in Drive). Nothing here links to Drive;
// the Drive file id is never shown, and only staff see the folder path (as plain text).
// Admins may remove an index row (the Drive file stays). Individuals never reach this page (app.js gate).
import { h, card, note, clear, pill, fmtDateTime } from './ui.js';
import {
  isStaffMember, canUseTrace, canDeleteRecording, groupRecordings, filterRecordings, fmtDuration, fmtBytes,
  LINE_LABEL, plainError,
} from './logic.js';

const countRows = (groups) => groups.reduce((n, g) => n + g.uploaders.reduce((k, u) => k + u.vehicles.reduce((j, v) => j + v.rows.length, 0), 0), 0);

export async function recordingsPage(ctx) {
  // (app.js already stops everybody else before any page runs; this is a second lock that names nothing)
  if (!canUseTrace(ctx.member)) return card('這個帳號不能使用這個頁面');
  const { api, member } = ctx;
  const staff = isStaffMember(member);
  const mayDelete = canDeleteRecording(member);

  let rows = null;          // what the database returned (null while loading / after an error)
  let flash = null;         // one message after a delete
  const state = { line: '', q: '' };

  const lineSel = h('select', { id: 'recLine', 'aria-label': '產品線', onchange: (e) => { state.line = e.currentTarget.value; draw(); } },
    h('option', { value: '' }, '全部產品線'),
    Object.entries(LINE_LABEL).map(([v, label]) => h('option', { value: v }, label)));
  const search = h('input', {
    id: 'recSearch', type: 'search', placeholder: staff ? '搜尋序號、使用者、信箱' : '搜尋序號、上傳者、信箱', autocomplete: 'off',
    autocapitalize: 'off', spellcheck: 'false', 'aria-label': '搜尋',
    oninput: (e) => { state.q = e.currentTarget.value; draw(); },
  });
  const summary = h('p', { class: 'muted', 'aria-live': 'polite' });
  const msg = h('div', { role: 'status', 'aria-live': 'polite' });
  const body = h('div', { class: 'stack' });

  const root = h('div', { class: 'stack' },
    card('錄製紀錄',
      h('p', { class: 'muted' }, staff
        ? '用 ToolR App 上傳的行車錄製。依客戶／個人使用者、上傳的人、車輛分組，最新的在前。'
        : '貴公司用 ToolR App 上傳的行車錄製。依上傳的人、車輛分組，最新的在前。'),
      note('目前這裡只列出紀錄，還不能直接開啟或下載檔案。'),
      h('label', { class: 'field' }, h('span', {}, '產品線'), lineSel),
      h('label', { class: 'field' }, h('span', {}, '搜尋'), search),
      summary, msg),
    body);

  function draw() {
    clear(msg);
    if (flash) { msg.append(note(flash.text, flash.kind)); flash = null; }
    if (rows === null) return;
    const shown = filterRecordings(rows, state);
    const groups = groupRecordings(shown, { staff });
    const total = countRows(groupRecordings(rows, { staff }));
    const count = countRows(groups);
    summary.textContent = !total ? '' : count === total ? `共 ${total} 筆。` : `符合條件 ${count} 筆，共 ${total} 筆。`;
    if (!total) {
      clear(body).append(card(null, h('p', { class: 'muted' }, staff
        ? '目前還沒有任何錄製紀錄。有人用 ToolR App 上傳行車錄製後，就會出現在這裡。'
        : '貴公司目前還沒有錄製紀錄。用 ToolR App 上傳行車錄製後，就會出現在這裡。')));
      return;
    }
    if (!count) {
      clear(body).append(card(null, h('p', { class: 'muted' }, '沒有符合條件的錄製紀錄。請換個產品線或搜尋字詞。')));
      return;
    }
    clear(body).append(...groups.map(groupCard));
  }

  function groupCard(g) {
    const title = g.kind === 'customer' ? (staff ? `客戶：${g.label}` : g.label) : g.label;
    return h('section', { class: 'card rec-group', 'data-group': g.kind },
      h('h2', {}, title),
      g.uploaders.map((u) => h('div', { class: 'rec-uploader' },
        h('h3', {}, u.label, u.email && u.email !== u.label ? h('small', { class: 'muted' }, `　${u.email}`) : null),
        u.vehicles.map((v) => h('div', { class: 'rec-vehicle' },
          h('p', { class: 'rec-car' }, h('strong', {}, v.label), v.model ? h('small', { class: 'muted' }, `　${v.model}`) : null),
          h('ul', { class: 'list plain' }, v.rows.map(recordRow)))))));
  }

  function recordRow(r) {
    const facts = [
      ['長度', fmtDuration(r.duration_s)], ['大小', fmtBytes(r.size_bytes)], ['韌體', r.fw_version],
      ['上傳者', r.uploader_label], ['檔名', r.file_name],
      staff ? ['資料夾', r.drive_folder_path] : null,
    ].filter((x) => x && x[1] != null && x[1] !== '');
    // (h() skips null children; Element.append(null) would write the text "null")
    return h('li', { class: 'rec', 'data-id': r.id },
      h('div', { class: 'between' },
        h('strong', {}, fmtDateTime(r.started_at) || '開始時間不明'),
        h('span', { class: 'row-tags' }, r.product_line ? pill(LINE_LABEL[r.product_line] || r.product_line) : pill('產品線不明'))),
      h('p', { class: 'muted rec-facts' }, facts.map(([k, v]) => `${k}：${v}`).join('　')),
      r.note ? h('p', { class: 'rec-note' }, `備註：${r.note}`) : null,
      mayDelete ? deleteControl(r) : null);
  }

  // Admin only: a button that first asks, in plain words, before anything is removed.
  function deleteControl(r) {
    const box = h('div', { class: 'rec-delete' });
    const ask = h('button', { class: 'btn small', type: 'button', onclick: () => {
      ask.hidden = true;
      const out = h('div', { 'aria-live': 'polite' });
      const yes = h('button', { class: 'btn small danger', type: 'button', onclick: async () => {
        if (yes.disabled) return;
        yes.disabled = true; no.disabled = true;
        clear(out);
        try {
          await api.deleteRecording(r.id);
        } catch (e) {
          out.append(note(`沒有刪除：${plainError(e, '刪除沒有成功，請稍後再試。')}`, 'warn'));
          yes.disabled = false; no.disabled = false;
          return;
        }
        rows = rows.filter((x) => x.id !== r.id);
        flash = { text: `已刪除「${r.file_name || '這筆紀錄'}」的紀錄。Google Drive 裡的檔案沒有被刪除。`, kind: 'good' };
        draw();
      } }, '確定刪除');
      const no = h('button', { class: 'btn small', type: 'button', onclick: () => { clear(box).append(ask); ask.hidden = false; } }, '取消');
      clear(box).append(h('div', { class: 'confirm' },
        h('p', {}, h('strong', {}, '要刪除這筆紀錄嗎？')),
        h('p', {}, '這只會刪掉網站上的這一筆紀錄（索引），Google Drive 裡的錄製檔不會被刪除，要刪檔案得另外到 Drive 處理。刪掉後這筆紀錄就不會再出現在清單裡，也無法從這裡復原。'),
        h('div', { class: 'actions' }, yes, no), out));
    } }, '刪除這筆紀錄');
    box.append(ask);
    return box;
  }

  async function load() {
    rows = null;
    summary.textContent = '';
    clear(body).append(card(null, h('p', { class: 'muted loading' }, '載入中…')));
    try {
      rows = await api.listRecordings();
    } catch (e) {
      clear(body).append(card('錄製紀錄沒有載入成功',
        h('p', {}, plainError(e, '錄製紀錄沒有載入成功，請稍後再試。')),
        h('button', { class: 'btn', type: 'button', onclick: () => load() }, '重新載入')));
      return;
    }
    draw();
  }

  load();
  return root;
}
