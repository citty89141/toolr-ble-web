// #/report  回報問題. Two entries that converge on the same form:
//   連線帶入 (sn / fw / codes / sig in the address, filled by the phone app, read-only)
//   自己選   (model -> serial (optional) -> error code -> symptom -> text -> links)
// Before submitting, known issues for model + error code are checked.
import { h, add, card, note, facts, clear, downloadLinks } from './ui.js';
import { codeLabel, codesFor, NO_CODE, CATEGORIES } from './codes.js';
import { familyOf, parseConnectedParams, parseLinks, decideBeforeSubmit, normalizeSerial, plainError, pickBatch } from './logic.js';
import { chooseBatchCard } from './page-vehicle.js';
import { photoPicker, sendPhotos } from './photos.js';

export async function reportPage(ctx, route) {
  const { api } = ctx;
  const models = await api.listModels();
  const root = h('div', { class: 'stack' });
  const conn = parseConnectedParams(location.search, route.query);
  const prefillSn = normalizeSerial(route.query.get('for') || '');
  const chosen = route.query.get('c') || null;   // the batch, when the serial alone is not enough

  // ---- who is this vehicle? (connected entry) ----
  let known = null; // { customer, model, shipDate, line, sn, fw, codes }
  let connNote = null;
  if (conn) {
    const rows = conn.sn ? await api.lookupSerial(conn.sn) : [];
    const sig = conn.sig ? await api.lookupSig(conn.sig) : null;
    const r = pickBatch(rows, { componentId: chosen }).row;
    if (!r && rows.length) {
      // keep everything the App passed along, add the batch the person picks
      const q = new URLSearchParams({ sn: conn.sn, fw: conn.fw, sig: conn.sig, codes: conn.codes.join(',') });
      return chooseBatchCard(conn.sn, rows, (x) => `#/report?${q}&c=${encodeURIComponent(x.component_id)}`);
    }
    if (r) {
      const info = models.find((m) => m.customer === r.customer && m.vehicle_model === r.vehicle_model);
      known = { customer: r.customer, model: r.vehicle_model, shipDate: r.ship_date, line: familyOf(info, sig).line, sn: conn.sn, fw: conn.fw, codes: conn.codes };
    } else connNote = '用連線帶入的序號查不到車，請改成自己選。';
  }

  const photos = api.canPhoto ? photoPicker() : null;
  const errBox = h('div', { class: 'errors', role: 'alert' });
  const form = known ? connectedForm(known) : manualForm();
  root.append(card('回報問題', connNote ? note(connNote, 'warn') : null, ...form.parts));

  // ---- form pieces ----
  function connectedForm(k) {
    const summary = h('div', { class: 'filled' },
      h('p', { class: 'muted' }, '以下資料由連線帶入，不能修改：'),
      facts([['控制器序號', k.sn], ['車型', `${k.model}（${k.customer}）`], ['韌體版本', k.fw || '沒有帶入'],
        ['錯誤碼', k.codes.length ? k.codes.join('、') : '沒有'], ['硬體識別', conn.sig || null]]),
      h('a', { href: '#/report?manual=1' }, '改成自己選'));
    const common = commonFields();
    return {
      parts: [summary, ...common.nodes, submitBtn()],
      read: () => ({
        customer: k.customer, target_sn: k.sn, target_vehicle: k.model, target_ship_date: k.shipDate,
        entry_path: 'ble', product_line: k.line, error_codes: k.codes, reported_fw_version: k.fw || null, ...common.read(),
      }),
      validate: () => common.validate(),
    };
  }

  function manualForm() {
    const multi = new Set(models.map((m) => m.customer)).size > 1;
    const modelSel = h('select', { id: 'model', required: true },
      h('option', { value: '' }, '請選擇車型'),
      models.map((m, i) => h('option', { value: String(i) }, multi ? `${m.vehicle_model}（${m.customer}）` : m.vehicle_model)));
    const sn = h('input', { id: 'sn', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: '不知道可以不填' });
    const snHint = h('p', { class: 'muted' });
    const codeSel = h('select', { id: 'code' });
    const curModel = () => models[Number(modelSel.value)];
    const lineOf = () => (curModel() ? familyOf(curModel()).line : null);

    const fillCodes = () => {
      add(clear(codeSel), [h('option', { value: '' }, '請選擇儀表上的錯誤碼'),
        codesFor(lineOf()).map((c) => h('option', { value: c }, codeLabel(c))),
        h('option', { value: NO_CODE }, '沒有錯誤碼／不確定')]);
    };
    fillCodes();
    modelSel.addEventListener('change', fillCodes);

    // typed serial: if we know it, pick its model for the person
    sn.addEventListener('change', async () => {
      const s = normalizeSerial(sn.value);
      snHint.textContent = '';
      if (!s) return;
      const rows = await api.lookupSerial(s);
      const r = pickBatch(rows, { componentId: s === prefillSn ? chosen : null }).row;
      if (!r && rows.length) {
        snHint.textContent = `這個序號在 ${rows.length} 批出貨裡都有（${rows.map((x) => `${x.vehicle_model}，出貨 ${x.ship_date}`).join('；')}），請自己選車型。`;
        return;
      }
      if (!r) { snHint.textContent = '查不到這個序號，仍可繼續回報，序號會照你輸入的記錄。'; return; }
      const i = models.findIndex((m) => m.customer === r.customer && m.vehicle_model === r.vehicle_model);
      if (i >= 0) { modelSel.value = String(i); fillCodes(); }
      snHint.textContent = `已找到這台車：${r.vehicle_model}（出貨 ${r.ship_date}）`;
    });
    if (prefillSn) { sn.value = prefillSn; sn.dispatchEvent(new Event('change')); }

    const common = commonFields();
    return {
      parts: [
        field('車型', modelSel), field('控制器序號（選填）', sn, snHint), field('儀表上的錯誤碼', codeSel),
        ...common.nodes, submitBtn(),
      ],
      read: () => {
        const m = curModel(), code = codeSel.value;
        return {
          customer: m?.customer, target_sn: normalizeSerial(sn.value) || null, target_vehicle: m?.vehicle_model,
          target_ship_date: null, entry_path: 'manual', product_line: lineOf(),
          error_codes: code && code !== NO_CODE ? [code] : [], reported_fw_version: null, ...common.read(),
        };
      },
      validate: () => {
        const e = [];
        if (!curModel()) e.push('請選擇車型。');
        if (!codeSel.value) e.push('請選擇錯誤碼，沒有的話選「沒有錯誤碼／不確定」。');
        return [...e, ...common.validate()];
      },
    };
  }

  function commonFields() {
    const cat = h('select', { id: 'cat' }, h('option', { value: '' }, '請選擇'), CATEGORIES.map((c) => h('option', { value: c }, c)));
    const usage = h('textarea', { id: 'usage', rows: 3, placeholder: '例如：每天通勤、載重、路況、天氣' });
    const what = h('textarea', { id: 'what', rows: 4, placeholder: '發生了什麼事？什麼時候發生？' });
    const links = h('textarea', { id: 'links', rows: 3, placeholder: photos ? '影片、錄製檔的 https 連結，一行一個' : '照片、影片、錄製檔的 https 連結，一行一個', autocapitalize: 'off', spellcheck: 'false' });
    return {
      nodes: [field('症狀分類', cat), field('使用情境', usage), field('問題現象', what), photos?.node, field('附件連結（選填）', links)].filter(Boolean),
      read: () => ({
        category: cat.value, usage_scenario: usage.value.trim(), issue_phenomenon: what.value.trim(),
        attachments: parseLinks(links.value).ok.map((url) => ({ url, name: hostOf(url), kind: 'other' })),
      }),
      validate: () => {
        const e = [];
        if (!cat.value) e.push('請選擇症狀分類。');
        if (!what.value.trim()) e.push('請寫下問題現象。');
        const bad = parseLinks(links.value).bad;
        if (bad.length) e.push(`附件連結必須以 https:// 開頭：${bad[0]}`);
        return e;
      },
    };
  }

  function submitBtn() { return h('div', {}, errBox, h('button', { class: 'btn primary block', type: 'button', id: 'submit', onclick: onSubmit }, '送出回報')); }

  async function onSubmit(ev) {
    const btn = ev.currentTarget;
    clear(errBox);
    const errs = form.validate();
    if (errs.length) { errBox.append(h('ul', {}, errs.map((e) => h('li', {}, e)))); return; }
    btn.disabled = true;
    try {
      const p = form.read();
      let matches = [];
      for (const code of p.error_codes) matches = matches.concat(await api.lookupKnownIssues({ model: p.target_vehicle, code }));
      const d = decideBeforeSubmit(matches, p.error_codes);
      if (d.action === 'show') showKnownIssue(d.issue, p);
      else await send(p);
    } catch (e) {
      errBox.append(note(`送出失敗：${plainError(e)}`, 'warn'));
    } finally { btn.disabled = false; }
  }

  function showKnownIssue(k, payload) {
    clear(root).append(card('這個問題已經有處理方式',
      h('p', {}, h('strong', {}, `${k.code}　${k.title}`)),
      k.description ? h('p', {}, k.description) : null,
      facts([['修正版本', k.fixed_fw_version || k.fw_production_version], ['建議處理', k.advice], ['版本說明', k.release_notes]]),
      h('h3', {}, '下載'), downloadLinks(k),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary block', type: 'button', onclick: () => done() }, '照這個處理'),
        h('button', { class: 'btn block', type: 'button', onclick: (ev) => {
          // one report per click: locked until it failed
          const b = ev.currentTarget;
          if (b.disabled) return;
          b.disabled = true;
          send(payload).catch((e) => { root.append(note(`送出失敗：${plainError(e)}`, 'warn')); b.disabled = false; });
        } }, '還是要回報'))));
  }
  function done() {
    clear(root).append(card('好的', h('p', {}, '這次不會送出回報。照上面的方式處理後如果還是有問題，再回來回報就可以。'),
      h('a', { class: 'btn block', href: '#/' }, '回到查車')));
  }
  async function send(payload) {
    const { id } = await api.createIssue(payload);
    const items = photos ? [...photos.items] : [];
    const photoBox = h('div', { 'aria-live': 'polite' });
    clear(root).append(card('已送出回報',
      h('p', {}, '我們收到了。接下來：'), photoBox,
      h('ol', {}, h('li', {}, 'Endex 會查看你的回報，狀態會從「新回報」變成「處理中」。'),
        h('li', {}, '如果需要你補充資料，狀態會變成「等客戶回覆」。'),
        h('li', {}, '你可以隨時在「我的回報」看進度和 Endex 的回覆。')),
      h('a', { class: 'btn primary block', href: `#/issues/${encodeURIComponent(id)}` }, '看這筆回報'),
      h('a', { class: 'btn block', href: '#/' }, '回到查車')));
    // the report is stored already: a photo that fails is tried again here, the report is never sent twice
    if (items.length) await sendPhotos(api, id, items, photoBox);
  }
  return root;
}

function field(label, control, extra) {
  return h('label', { class: 'field' }, h('span', {}, label), control, extra || null);
}
function hostOf(url) { try { return new URL(url).hostname; } catch { return ''; } }
