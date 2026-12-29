// #/v/<serial>  這台車的履歷頁.
import { h, card, note, facts, pill, downloadLinks, badge, extLink, fmtDateTime } from './ui.js';
import { LINE_LABEL, isStaffMember, fmtDuration } from './logic.js';

const RIDES_SHOWN = 10;
const vehicleHref = (sn, componentId) => `#/v/${encodeURIComponent(sn)}${componentId ? `?c=${encodeURIComponent(componentId)}` : ''}`;

export async function vehiclePage(ctx, route) {
  const sn = route.parts[1] || '';
  const v = await ctx.api.getVehicle(sn, { componentId: route.query?.get('c') || null });
  if (!v) {
    return card('找不到這台車', h('p', {}, `查不到序號「${sn}」。`), h('p', {}, h('a', { class: 'btn', href: '#/' }, '回到查車')));
  }
  if (v.choose) return chooseBatchCard(v.serial, v.choose, (r) => vehicleHref(v.serial, r.component_id));
  const staff = isStaffMember(ctx.member);
  return h('div', { class: 'stack' },
    statusCard(v),
    compositionCard(v),
    versionCard(v),
    issuesCard(v),
    staff ? internalCard(v) : null,
    ridesCard(v),
  );
}

/** One serial, several shipments: the person says which one. hrefOf(row) -> where a choice leads. */
export function chooseBatchCard(serial, rows, hrefOf) {
  return card('這個序號在好幾批出貨裡都有',
    h('p', {}, `序號「${serial}」對到 ${rows.length} 批，光看序號分不出是哪一台。請照車型和出貨日期選一批：`),
    h('ul', { class: 'list' }, rows.map((r) => h('li', {}, h('a', { class: 'row', href: hrefOf(r), 'data-component': r.component_id },
      h('span', { class: 'row-main' }, h('strong', {}, r.vehicle_model || '（車型未填）'),
        h('small', {}, [r.customer, `出貨 ${r.ship_date || '日期未填'}`, r.model].filter(Boolean).join('　'))))))),
    h('p', { class: 'muted' }, '不確定的話，請把控制器貼紙和車子的照片給 Endex 確認。'));
}

/** What the vehicle itself reported: the ride recordings uploaded from the ToolR App (a list, not the files). */
function ridesCard(v) {
  if (!v.rides) return card('實車資料', note('騎乘錄製沒有載入成功，請稍後重新整理。', 'warn'));
  const { rows, lastFw } = v.rides;
  if (!rows.length) {
    return card('實車資料', h('p', { class: 'muted' }, '還沒有這個序號的騎乘錄製。'),
      h('p', { class: 'muted' }, '先前出貨的車，控制器裡的序號可能和貼紙不同，錄製要在「錄製紀錄」裡找。'));
  }
  const more = rows.length - RIDES_SHOWN;
  return card('實車資料',
    v.sharedSerial ? note('這個序號在好幾批出貨裡都有，下面的錄製不一定是這一台。', 'warn') : null,
    facts([['車上的韌體', lastFw ? `${lastFw.version}${lastFw.at ? `（${fmtDateTime(lastFw.at)} 錄製時）` : ''}` : null],
      ['控制器裡的序號', v.deviceSn]]),
    h('h3', {}, `騎乘錄製（${rows.length >= 200 ? '最近 200' : rows.length} 筆）`),
    h('ul', { class: 'list plain' }, rows.slice(0, RIDES_SHOWN).map((r) => h('li', { class: 'ride', 'data-id': r.id },
      h('strong', {}, fmtDateTime(r.started_at) || '開始時間不明'), '　',
      h('span', { class: 'muted' }, [fmtDuration(r.duration_s), r.fw_version, r.uploader_label].filter(Boolean).join('　'))))),
    more > 0 ? h('p', { class: 'muted' }, `還有 ${more} 筆較早的，在「錄製紀錄」可以看到。`) : null,
    h('p', {}, h('a', { href: '#/recordings' }, '到錄製紀錄')));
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
    v.sharedSerial ? h('p', { class: 'muted' }, '別批出貨也有這個序號。', h('a', { href: vehicleHref(v.serial) }, '看有哪幾批')) : null,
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

// Problems another vehicle of this batch reported and Endex marked fixed: shown on every vehicle of the batch.
function batchFixesBlock(v) {
  const list = (v.batchFixes || []).filter((f) => !f.thisVehicle);
  if (!list.length) return null;
  return [
    h('h3', {}, '同一批的車回報過、已經修正的問題'),
    h('ul', { class: 'list' }, list.map((f) => h('li', {}, h('a', { class: 'row', href: `#/issues/${encodeURIComponent(f.id)}` },
      h('span', { class: 'row-main' }, h('strong', {}, f.title)), pill(`已在 ${f.version} 修正`, 'good'))))),
    note(`這台車出廠韌體是 ${v.controller.fw || '（沒有資料）'}。比上面的修正版本舊的話，這台車也可能遇到同樣的問題，可以照「版本」一欄更新。`),
  ];
}

function issuesCard(v) {
  return card('問題紀錄',
    v.reports.length
      ? h('ul', { class: 'list' }, v.reports.map((i) => h('li', {}, h('a', { class: 'row', href: `#/issues/${encodeURIComponent(i.id)}` },
        h('span', { class: 'row-main' }, h('strong', {}, i.issue_phenomenon || i.category || '（未填寫）')),
        h('span', { class: 'row-tags' }, i.fixed_in_version ? pill(`已在 ${i.fixed_in_version} 修正`, 'good') : null, badge(i.status))))))
      : h('p', { class: 'muted' }, '這台車還沒有人回報過問題。'),
    h('p', { class: 'muted' }, `同一批（${v.vehicleModel}）共有 ${v.batchIssueCount} 筆回報。`),
    batchFixesBlock(v),
    h('a', { class: 'btn primary block', href: `#/report?for=${encodeURIComponent(v.serial)}${v.sharedSerial ? `&c=${encodeURIComponent(v.componentId)}` : ''}` }, '回報這台車的問題'),
  );
}

function internalCard(v) {
  return card('內部資料（只有 Endex 員工看得到）',
    facts([['採購單號', v.poNo], ['出貨批次備註', v.internalNote], ['控制器備註', v.controllerNote],
      ['韌體（完整檔，產線燒錄用，僅 Endex 內部）', v.controllerFwUrl ? extLink(v.controllerFwUrl, '開啟連結') : null]]),
    !v.poNo && !v.internalNote && !v.controllerNote && !v.controllerFwUrl ? h('p', { class: 'muted' }, '沒有內部資料。') : null,
  );
}
