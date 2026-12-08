// #/v/<serial>  這台車的履歷頁.
import { h, card, note, facts, pill, downloadLinks, badge, extLink } from './ui.js';
import { LINE_LABEL, isStaffMember } from './logic.js';

export async function vehiclePage(ctx, route) {
  const sn = route.parts[1] || '';
  const v = await ctx.api.getVehicle(sn);
  if (!v) {
    return card('找不到這台車', h('p', {}, `查不到序號「${sn}」。`), h('p', {}, h('a', { class: 'btn', href: '#/' }, '回到查車')));
  }
  const staff = isStaffMember(ctx.member);
  return h('div', { class: 'stack' },
    statusCard(v),
    compositionCard(v),
    versionCard(v),
    issuesCard(v),
    staff ? internalCard(v) : null,
    card('實車資料', pill('之後提供'),
      h('p', { class: 'muted' }, '產線快檢結果、車上實際的韌體版本、騎乘錄製，之後會顯示在這裡。')),
  );
}

function warrantyText(w, months) {
  if (w.state === 'unknown') return '保固：沒有資料';
  return w.state === 'in' ? `保固內，到 ${w.endDate}（${months} 個月）` : `已過保固，${w.endDate} 到期`;
}

function statusCard(v) {
  return h('section', { class: 'card status' },
    h('p', { class: 'serial' }, v.serial),
    h('p', { class: 'strong' }, v.vehicleModel),
    h('p', { class: 'muted' }, `${v.customer}　|　出貨 ${v.shipDate}`),
    h('p', {}, pill(warrantyText(v.warranty, v.warrantyMonths), v.warranty.state === 'in' ? 'good' : v.warranty.state === 'expired' ? 'warn' : '')),
  );
}

function compositionCard(v) {
  const c = v.controller;
  return card('這台車的組成',
    h('h3', {}, '控制器'),
    facts([['型號', c.model], ['硬體版本', c.hw], ['出廠韌體', c.fw], ['出廠參數版本', c.param],
      ['產品線', v.family.line ? LINE_LABEL[v.family.line] : '尚未確認']]),
    shippedFiles(c),
    v.parts.length ? h('h3', {}, '其他零件') : null,
    v.parts.length ? h('ul', { class: 'list plain' }, v.parts.map((p) =>
      h('li', { class: 'part' },
        h('span', {}, h('strong', {}, p.label), '　', [p.model, p.detail].filter(Boolean).join('　')),
        pill('同一批')))) : null,
    note('電池、馬達、感測器、顯示器是這一批出貨的資料，不一定就是裝在這台車上的那一顆。'),
  );
}

/** OTA firmware / parameter file recorded with this shipment (nothing when there are none). */
function shippedFiles(c) {
  const items = [[c.otaUrl, '韌體（OTA 加密檔）'], [c.paramUrl, '參數檔']].filter(([u]) => u);
  if (!items.length) return null;
  return [h('h3', {}, '出貨時的檔案'), h('ul', { class: 'links' }, items.map(([u, label]) => h('li', {}, extLink(u, label))))];
}

function versionCard(v) {
  const { state, latest, fixes } = v.version;
  const fam = v.family;
  const body = [facts([['出廠韌體', v.controller.fw], ['這個車型最新版', latest ? (latest.fw_production_version || latest.version_number) : null]])];
  if (!latest) body.push(note('目前沒有這個車型的版本發布紀錄。'));
  else if (state === 'newer') {
    body.push(note(`有比出廠版本更新的版本：${latest.fw_production_version}（${latest.release_date || '日期未填'}）。`, 'good'));
    if (latest.release_notes) body.push(h('h3', {}, '這個版本修正了什麼'), h('p', {}, latest.release_notes));
    if (fixes.length) body.push(h('ul', { class: 'list plain' }, fixes.map((k) => h('li', {}, h('strong', {}, k.code), '　', k.title))));
    body.push(h('h3', {}, '下載'), downloadLinks(latest));
    body.push(updateHint(fam));
  } else if (state === 'same') body.push(note('這台車的出廠韌體已經是最新版。', 'good'));
  else if (state === 'older') body.push(note('這個車型最新發布的版本比出廠版本舊，不需要更新。'));
  else body.push(note('無法比較版本（缺少出廠韌體或版本資料），請聯絡 Endex 確認。'));
  return card('版本', ...body);
}

function updateHint(fam) {
  if (fam.connection === 'toola') {
    return h('div', { class: 'hint' }, h('strong', {}, '用 Tool A 燒錄'),
      h('p', {}, '這台車要用電腦上的 Tool A 更新：先下載上面的檔案，再用 Tool A 選擇檔案燒錄。'));
  }
  if (fam.connection === 'toolb') {
    return h('div', { class: 'hint' }, h('strong', {}, '可用手機 App 更新'),
      h('p', {}, '這台車可以直接從手機 App 連線更新，不用自己下載檔案。'));
  }
  return h('div', { class: 'hint' }, h('strong', {}, '更新方式尚未確認'),
    h('p', {}, '我們還不確定這台車用哪一種工具更新，請先聯絡 Endex。'));
}

function issuesCard(v) {
  return card('問題紀錄',
    v.reports.length
      ? h('ul', { class: 'list' }, v.reports.map((i) => h('li', {}, h('a', { class: 'row', href: `#/issues/${encodeURIComponent(i.id)}` },
        h('span', { class: 'row-main' }, h('strong', {}, i.issue_phenomenon || i.category || '（未填寫）')), badge(i.status)))))
      : h('p', { class: 'muted' }, '這台車還沒有人回報過問題。'),
    h('p', { class: 'muted' }, `同一批（${v.vehicleModel}）共有 ${v.batchIssueCount} 筆回報。`),
    h('a', { class: 'btn primary block', href: `#/report?for=${encodeURIComponent(v.serial)}` }, '回報這台車的問題'),
  );
}

function internalCard(v) {
  return card('內部資料（只有 Endex 員工看得到）',
    facts([['採購單號', v.poNo], ['出貨批次備註', v.internalNote], ['控制器備註', v.controllerNote],
      ['韌體（完整檔，產線燒錄用，僅 Endex 內部）', v.controllerFwUrl ? extLink(v.controllerFwUrl, '開啟連結') : null]]),
    !v.poNo && !v.internalNote && !v.controllerNote && !v.controllerFwUrl ? h('p', { class: 'muted' }, '沒有內部資料。') : null,
  );
}
