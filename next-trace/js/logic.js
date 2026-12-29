// Pure logic (no DOM, no network). Everything here is unit-tested in tests/.

/** A development address (the site served from this computer), not the published site. */
export const isLocalHost = (host) => /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/i.test(String(host ?? ''));
/**
 * Demo mode when any config value is empty, or ?demo=1 is in the address of a development host.
 * On the published site ?demo=1 does nothing: the demo shows the whole site (with fake data) to anyone,
 * including people who must not learn the site exists.
 */
export function isDemoMode(config, search = '', host = 'localhost') {
  if (isLocalHost(host) && new URLSearchParams(search).get('demo') === '1') return true;
  return !config.supabaseUrl || !config.supabaseKey || !config.googleClientId;
}

/** Normalise what a person typed into the search box (full-width digits, spaces). */
export function normalizeSerial(s) {
  return String(s ?? '').normalize('NFKC').trim();
}

// ---- serial ranges: same rules as public.sn_in_range() in the database -------
const WS = /^[\s 　]+|[\s 　]+$/g;
function clean(v) {
  let s = String(v ?? '').replace(WS, '');
  if (s.toLowerCase() === 'nan') s = '';
  return s;
}
/** 1) all digits -> numeric; 2) same prefix + digit tail -> compare tails; 3) text order. */
export function snInRange(sn, start, end) {
  const a = clean(sn), s = clean(start), e = clean(end);
  if (!a || !s || !e) return false;
  const digits = /^[0-9]+$/;
  if (digits.test(a) && digits.test(s) && digits.test(e)) {
    return BigInt(a) >= BigInt(s) && BigInt(a) <= BigInt(e);
  }
  const tail = (x) => (x.match(/[0-9]+$/) || [null])[0];
  const ta = tail(a), ts = tail(s), te = tail(e);
  if (ta && ts && te) {
    const pa = a.slice(0, a.length - ta.length);
    const ps = s.slice(0, s.length - ts.length);
    const pe = e.slice(0, e.length - te.length);
    if (pa === ps && ps === pe) return BigInt(ta) >= BigInt(ts) && BigInt(ta) <= BigInt(te);
  }
  return s <= a && a <= e; // plain code-unit order, like the database's "C" collation
}
/** A row with only sn_start counts as a range of one serial (same as lookup_serial). */
export function rowContainsSerial(row, sn) {
  const end = clean(row.sn_end) ? row.sn_end : row.sn_start;
  return snInRange(sn, row.sn_start, end);
}

/**
 * Which batch is this serial from? Serial ranges of different shipments can overlap, so one serial may match
 * several controller rows; taking the first one would show another vehicle's customer, warranty and firmware.
 * rows: lookup_serial rows. componentId: the batch the person picked. unit: the units row of this serial, if any
 * (a registered vehicle says which batch it belongs to).
 * -> { row } when it is certain, { row: null, candidates } when the person has to choose, { row: null, candidates: [] }
 *    when nothing matches.
 */
export function pickBatch(rows, { componentId = null, unit = null } = {}) {
  const list = rows || [];
  const by = (id) => (id ? list.find((r) => r.component_id === id) : null);
  const row = by(componentId) || by(unit?.component_id) || (list.length === 1 ? list[0] : null);
  return row ? { row, candidates: list } : { row: null, candidates: list };
}

// ---- warranty ----------------------------------------------------------------
function parseYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s ?? ''));
  return m ? { y: +m[1], mo: +m[2], d: +m[3] } : null;
}
const pad = (n) => String(n).padStart(2, '0');
/** 'YYYY-MM-DD' + months, clamped to the end of a shorter month (Jan 31 + 1 -> Feb 28). */
export function addMonths(ymd, months) {
  const p = parseYmd(ymd);
  if (!p || !Number.isFinite(months)) return null;
  const idx = p.y * 12 + (p.mo - 1) + months;
  const y = Math.floor(idx / 12), mo = (idx % 12) + 1;
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return `${y}-${pad(mo)}-${pad(Math.min(p.d, last))}`;
}
export function todayYmd(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
/** -> { state: 'in' | 'expired' | 'unknown', endDate } ; ship date + warranty months. */
export function warrantyInfo(shipDate, months, today = todayYmd()) {
  if (months == null || !shipDate) return { state: 'unknown', endDate: null };
  const endDate = addMonths(shipDate, Number(months));
  if (!endDate) return { state: 'unknown', endDate: null };
  return { state: today <= endDate ? 'in' : 'expired', endDate };
}

// ---- versions ----------------------------------------------------------------
/** Compare the numeric parts of two version strings ('UC1.3.0' vs 'UC1.2.0'). */
export function compareVersions(a, b) {
  const na = String(a ?? '').match(/\d+/g) || [];
  const nb = String(b ?? '').match(/\d+/g) || [];
  for (let i = 0; i < Math.max(na.length, nb.length); i++) {
    const d = (+(na[i] ?? 0)) - (+(nb[i] ?? 0));
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
/** Newest release: latest release_date, ties broken by firmware version. */
export function pickLatestRelease(releases) {
  const list = (releases || []).filter((r) => r && r.is_active !== false);
  list.sort((x, y) =>
    String(y.release_date ?? '').localeCompare(String(x.release_date ?? '')) ||
    compareVersions(y.fw_production_version, x.fw_production_version));
  return list[0] || null;
}
/** 'newer' | 'same' | 'older' | 'unknown' : latest release vs the factory firmware. */
export function compareToFactory(factoryFw, release) {
  if (!release || !release.fw_production_version || !factoryFw) return 'unknown';
  const c = compareVersions(release.fw_production_version, factoryFw);
  return c > 0 ? 'newer' : c < 0 ? 'older' : 'same';
}

// ---- product family ----------------------------------------------------------
/**
 * Decide the connection flow from vehicle_model_info (+ optional hardware_sigs row).
 * Unknown -> manual. UART never connects over Bluetooth.
 * -> { line, connection, bluetooth }
 */
export function familyOf(info, sigRow = null) {
  let line = sigRow?.product_line ?? null;
  let connection = sigRow?.connection ?? null;
  if (!line && info && !info.has_unknown_line && info.product_lines?.length === 1) line = info.product_lines[0];
  if (!connection && info?.connections?.length === 1) connection = info.connections[0];
  // Documented assumption: UART vehicles only ever use the desktop tool.
  if (line === 'uart') connection = 'toola';
  const bluetooth = (line === 'can' || line === 'schaca') && connection === 'toolb';
  return { line, connection, bluetooth };
}
export const LINE_LABEL = { uart: 'UART', can: 'CAN', schaca: 'Schaca' };

// ---- issues ------------------------------------------------------------------
export const STATUS_LABEL = {
  new: '新回報', in_progress: '處理中', waiting_customer: '等客戶回覆', resolved: '已解決',
};
export const statusLabel = (s) => STATUS_LABEL[s] || s || '';
export const ISSUE_STATUSES = Object.keys(STATUS_LABEL);
/** A report sent from the ToolR App by an 個人使用者 (no customer; only staff and the reporter can read it). */
export const isIndividualIssue = (i) => !!i && i.reporter_role === 'individual';

/** The columns staff fill in to answer a report. Whoever can read the report reads these too. */
export const ISSUE_REPLY_FIELDS = ['engineer_judgment', 'handling_method', 'fixed_in_version'];
/**
 * What to UPDATE on an issue so it becomes what the staff form holds.
 * want: { status?, engineer_judgment?, handling_method?, fixed_in_version? } ; current: the issue row.
 * -> { patch } with only the columns that really change (text is trimmed, blank becomes null), or { error }.
 * Nothing else can ever be in the patch: the reporter, the customer and the report text are not editable here.
 */
export function issueReplyPatch(want = {}, current = {}) {
  const patch = {};
  if (want.status !== undefined && want.status !== current.status) {
    if (!ISSUE_STATUSES.includes(want.status)) return { error: '狀態不正確。' };
    patch.status = want.status;
  }
  for (const k of ISSUE_REPLY_FIELDS) {
    if (want[k] === undefined) continue;
    const v = String(want[k] ?? '').trim() || null;
    if (v !== (String(current[k] ?? '').trim() || null)) patch[k] = v;
  }
  return { patch };
}

/**
 * The staff-only side of a report (table issue_internal, admin/endex only): the internal problem id (e.g. 'CAN-020')
 * and who handles it. want: { internal_ref?, assignee_id? } ; current: the issue_internal row (or null).
 * -> { patch } with only what really changes (text trimmed, blank becomes null), or { error }.
 * staffIds (optional): the people the form offered; an assignee outside that list is refused.
 */
export const INTERNAL_REF_MAX = 40;
export function issueInternalPatch(want = {}, current = {}, staffIds = null) {
  const patch = {};
  const cur = current || {};
  if (want.internal_ref !== undefined) {
    const v = String(want.internal_ref ?? '').trim() || null;
    if (v && v.length > INTERNAL_REF_MAX) return { error: `內部問題編號太長（最多 ${INTERNAL_REF_MAX} 個字）。` };
    if (v !== (String(cur.internal_ref ?? '').trim() || null)) patch.internal_ref = v;
  }
  if (want.assignee_id !== undefined) {
    const v = want.assignee_id || null;
    if (v && staffIds && !staffIds.includes(v) && v !== cur.assignee_id) return { error: '負責人要選 Endex 員工。' };
    if (v !== (cur.assignee_id || null)) patch.assignee_id = v;
  }
  return { patch };
}
/** How the history page names an assignee: their name when this person may read it, else a neutral word. */
export function assigneeLabel(id, people = []) {
  if (!id) return null;
  const p = people.find((m) => m.id === id);
  return p ? (p.display_name || p.email) : '其他員工';
}

/**
 * Reports of the same batch that staff marked fixed (fixed_in_version), for the history page:
 * [{ id, title, version, thisVehicle }], newest first. The fixed version is a column every reader of the report
 * already sees, so nothing staff-only gets out here.
 */
export function batchFixes(batchIssues = [], serial = '') {
  return batchIssues
    .filter((i) => String(i.fixed_in_version ?? '').trim())
    .sort((a, b) => String(b.created_at_utc || '').localeCompare(String(a.created_at_utc || '')))
    .map((i) => ({ id: i.id, title: i.issue_phenomenon || i.category || '（未填寫）', version: String(i.fixed_in_version).trim(),
      thisVehicle: !!serial && i.target_sn === serial }));
}

/** Does an issue belong to the same batch as this controller row? */
export function issueInBatch(issue, row) {
  if (issue.customer !== row.customer || issue.target_vehicle !== row.vehicle_model) return false;
  if (issue.target_sn && rowContainsSerial(row, issue.target_sn)) return true;
  return !!issue.target_ship_date && issue.target_ship_date === row.ship_date;
}

/**
 * Decision before submitting a report: look at the known-issue matches for the
 * chosen model + error code(s).
 * -> { action: 'show', issue }   a FIXED known issue matches: show it first
 *    { action: 'submit' }        nothing useful to show: just submit
 */
export function decideBeforeSubmit(matches, errorCodes) {
  const codes = (errorCodes || []).map((c) => String(c).trim().toUpperCase()).filter(Boolean);
  if (!codes.length) return { action: 'submit' };
  for (const k of matches || []) {
    if (k.status !== 'fixed') continue;
    const hit = (k.error_codes || []).some((c) => codes.includes(String(c).trim().toUpperCase()));
    if (hit) return { action: 'show', issue: k };
  }
  return { action: 'submit' };
}

// ---- who is the signed-in person ---------------------------------------------
export const isActive = (m) => !!m && m.status === 'active';
/** admin or endex, and approved. */
export const isStaffMember = (m) => isActive(m) && (m.role === 'admin' || m.role === 'endex');
/** The 帳號管理 page: active admins only. */
export const canOpenAdmin = (m) => isActive(m) && m.role === 'admin';
/**
 * Who this site is for: staff and customer companies. An 個人使用者 (role 'individual'), and any role this
 * site does not know, gets nothing here: no search, no report form, not even the site's name (2026-12-12:
 * consumers are not to learn that this system exists; their issue reports go through the ToolR App).
 */
export const TRACE_ROLES = ['admin', 'endex', 'customer'];
export const canUseTrace = (m) => isActive(m) && TRACE_ROLES.includes(m.role);
/**
 * The browser tab title. The site's name is shown only once the person is known to be staff or a customer:
 * before sign-in (shared with the ToolR App) the page is just「Endex 登入」, and a signed-in account the site
 * is not for (pending, rejected, disabled, 個人使用者, unknown role) sees only 'ENDEX'.
 */
export const SIGN_IN_TITLE = 'Endex 登入';
/** Pages with a name of their own in the tab title (route's first part -> name). */
export const SECTION_TITLE = { recordings: '錄製紀錄' };
export const pageTitle = (m, section = '') => (canUseTrace(m)
  ? (SECTION_TITLE[section] ? `${SECTION_TITLE[section]} | 車輛履歷 | ENDEX` : '車輛履歷 | ENDEX')
  : m ? 'ENDEX' : SIGN_IN_TITLE);

// ---- 錄製紀錄 (public.recordings via rpc list_recordings) ------------------------
/** Deleting a recordings row (the index entry, never the Drive file). The site offers it to admins only. */
export const canDeleteRecording = (m) => canOpenAdmin(m);
/** Group order of the list: customer companies, then 個人使用者, then Endex's own, then old files. */
export const RECORDING_GROUP_ORDER = ['customer', 'individual', 'endex', 'legacy'];
export const UNKNOWN_VEHICLE = '未知車輛';

/** 754.5 -> '12 分 35 秒' ; 3720 -> '1 小時 2 分' ; null -> '' */
export function fmtDuration(sec) {
  if (sec == null || sec === '' || !Number.isFinite(Number(sec)) || Number(sec) < 0) return '';
  const s = Math.round(Number(sec));
  if (s < 60) return `${s} 秒`;
  if (s < 3600) return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
  return `${Math.floor(s / 3600)} 小時 ${Math.floor((s % 3600) / 60)} 分`;
}
/** 1048576 -> '1.0 MB' ; null -> '' */
export function fmtBytes(n) {
  if (n == null || n === '' || !Number.isFinite(Number(n)) || Number(n) < 0) return '';
  const v = Number(n);
  if (v < 1024) return `${v} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let x = v / 1024, i = 0;
  while (x >= 1024 && i < units.length - 1) { x /= 1024; i++; }
  return `${x.toFixed(1)} ${units[i]}`;
}

const fold = (s) => String(s ?? '').normalize('NFKC').trim().toLowerCase();
/**
 * The product-line filter and the search box. line: '' (all) or 'uart' / 'can' / 'schaca'.
 * q: matched (case-insensitive, full-width folded) against the controller serial, the uploader's name and e-mail.
 */
export function filterRecordings(rows, { line = '', q = '' } = {}) {
  const want = fold(q);
  return (rows || []).filter((r) => (!line || r.product_line === line) &&
    (!want || [r.controller_sn, r.uploader_label, r.uploader_email].some((v) => fold(v).includes(want))));
}

const newestFirst = (a, b) =>
  (b.started_at ? 1 : 0) - (a.started_at ? 1 : 0) ||
  String(b.started_at ?? '').localeCompare(String(a.started_at ?? '')) ||
  String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')) ||
  String(a.id ?? '').localeCompare(String(b.id ?? ''));
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * rows of rpc('list_recordings') -> the page's tree:
 *   [{ kind, label, uploaders: [{ key, label, email, vehicles: [{ sn, model, label, rows: [...] }] }] }]
 * group (客戶公司 / 個人使用者 / Endex / 舊檔) -> uploader -> vehicle (controller serial, or 未知車輛) -> newest first.
 * staff false (customers): only customer-company groups are kept, whatever the rows say (the database already
 * returns only their own company's rows; this is a second lock so a customer page never shows another group).
 */
export function groupRecordings(rows, { staff = false } = {}) {
  const groups = new Map();
  for (const r of rows || []) {
    const kind = RECORDING_GROUP_ORDER.includes(r.group_kind) ? r.group_kind : 'legacy';
    if (!staff && kind !== 'customer') continue;
    const gKey = kind === 'customer' ? `customer\u0000${r.customer ?? r.group_label ?? ''}` : kind;
    let g = groups.get(gKey);
    if (!g) {
      const label = kind === 'customer' ? (r.customer || r.group_label || '（客戶不明）')
        : kind === 'individual' ? '個人使用者' : kind === 'endex' ? 'Endex' : '舊檔（上傳者不明）';
      g = { kind, label, byUploader: new Map() };
      groups.set(gKey, g);
    }
    const uKey = r.uploader_id || r.uploader_email || `label:${r.uploader_label ?? ''}`;
    let u = g.byUploader.get(uKey);
    if (!u) { u = { key: uKey, label: r.uploader_label || r.uploader_email || '（不明）', email: r.uploader_email || '', byVehicle: new Map() }; g.byUploader.set(uKey, u); }
    const sn = String(r.controller_sn ?? '').trim();
    let v = u.byVehicle.get(sn);
    if (!v) { v = { sn: sn || null, model: r.vehicle_model || null, label: sn || UNKNOWN_VEHICLE, rows: [] }; u.byVehicle.set(sn, v); }
    if (!v.model && r.vehicle_model) v.model = r.vehicle_model;
    v.rows.push(r);
  }
  const out = [...groups.values()].sort((a, b) =>
    RECORDING_GROUP_ORDER.indexOf(a.kind) - RECORDING_GROUP_ORDER.indexOf(b.kind) || byText(a.label, b.label));
  return out.map((g) => ({
    kind: g.kind, label: g.label,
    uploaders: [...g.byUploader.values()]
      .sort((a, b) => byText(a.email || '￿', b.email || '￿') || byText(a.label, b.label))
      .map((u) => ({
        key: u.key, label: u.label, email: u.email,
        // known serials in text order, 未知車輛 last
        vehicles: [...u.byVehicle.values()]
          .sort((a, b) => (a.sn ? 0 : 1) - (b.sn ? 0 : 1) || byText(a.sn ?? '', b.sn ?? ''))
          .map((v) => ({ ...v, rows: v.rows.slice().sort(newestFirst) })),
      })),
  }));
}

/**
 * The recordings to show on one vehicle's page, newest first. rows: list_recordings rows already narrowed to this
 * controller. Customers: only their company's rows (second lock, as in groupRecordings).
 * -> { rows, lastFw } ; lastFw = { version, at } of the newest recording that says which firmware was on the vehicle.
 */
export function vehicleRides(rows, { staff = false } = {}) {
  const list = (rows || []).filter((r) => staff || r.group_kind === 'customer').sort(newestFirst);
  const withFw = list.find((r) => r.fw_version);
  return { rows: list, lastFw: withFw ? { version: withFw.fw_version, at: withFw.started_at || null } : null };
}

// ---- errors shown to people --------------------------------------------------
const HAS_CJK = /[㐀-鿿]/;
/**
 * An error as one plain Traditional Chinese sentence. Messages this site wrote itself (Chinese) pass through;
 * database / network / sign-in errors (English, codes) are explained, and anything unknown becomes `fallback`.
 */
export function plainError(err, fallback = '發生錯誤，請稍後再試。') {
  const msg = String(err?.message ?? err ?? '');
  const code = String(err?.code ?? '');
  if (HAS_CJK.test(msg)) return msg;
  if (/failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(msg)) return '連不上伺服器，請檢查網路後再試一次。';
  if (/jwt|refresh token|session.*(expired|missing)|not authenticated/i.test(msg) || code === 'PGRST301') return '登入已經過期，請重新整理頁面再登入一次。';
  if (code === '23503' || /foreign key/i.test(msg)) return '找不到這筆回報（可能已經被刪除）。';
  if (/issues_status_check/i.test(msg)) return '狀態不正確。';
  if (/body_not_blank/i.test(msg)) return '請先寫筆記內容。';
  if (code === '42501' || /row-level security|permission denied/i.test(msg)) return '沒有權限（資料庫拒絕）。';
  return fallback;
}

// ---- routing / links ---------------------------------------------------------
/** '#/v/ABC?x=1' -> { parts: ['v','ABC'], query: URLSearchParams } */
export function parseRoute(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  const i = raw.indexOf('?');
  const path = i < 0 ? raw : raw.slice(0, i);
  const qs = i < 0 ? '' : raw.slice(i + 1);
  const parts = path.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  return { parts, query: new URLSearchParams(qs) };
}
/** Values the phone app passes: sn, fw, codes (comma separated), sig. null when none. */
export function parseConnectedParams(search, hashQuery) {
  const q = new URLSearchParams(search || '');
  for (const [k, v] of hashQuery || []) q.set(k, v); // the hash part wins
  if (q.get('manual') === '1') return null;
  const sn = (q.get('sn') || '').trim(), fw = (q.get('fw') || '').trim(), sig = (q.get('sig') || '').trim();
  const codes = (q.get('codes') || '').split(',').map((c) => c.trim()).filter(Boolean);
  if (!sn && !fw && !sig && !codes.length) return null;
  return { sn: normalizeSerial(sn), fw, sig, codes };
}
export const isHttps = (u) => /^https:\/\/[^\s]+$/i.test(String(u || ''));
/** Lines of text -> unique https links; anything else is reported back. */
export function parseLinks(text) {
  const ok = [], bad = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    (isHttps(t) ? ok : bad).push(t);
  }
  return { ok: [...new Set(ok)], bad };
}

// ---- the vehicle history page model --------------------------------------------
export const PART_LABEL = { Battery: '電池', Motor: '馬達', Sensor: '感測器', Display: '顯示器', 'Cables_周邊': '周邊線材' };

/**
 * Put the raw rows together for the history page.
 * in: { serial, row (lookup_serial row), batch {shipment, components}, info (vehicle_model_info row),
 *       sig, releases, knownIssues, vehicleIssues, batchIssues, isStaff, today,
 *       candidates (every row with this serial), unit (units row or null), rides (recording rows, null = failed) }
 */
export function buildVehicleView(i) {
  const { row, batch, isStaff } = i;
  const comps = batch?.components || [];
  const ctrl = comps.find((c) => c.id === row.component_id) || {};
  const months = row.warranty_months ?? ctrl.warranty_months ?? comps.find((c) => c.warranty_months != null)?.warranty_months;
  const family = familyOf(i.info, i.sig);
  const latest = pickLatestRelease(i.releases);
  const state = compareToFactory(ctrl.fw_version ?? row.fw_version, latest);
  const fixes = latest ? (i.knownIssues || []).filter((k) => k.fixed_release_id === latest.id) : [];
  return {
    serial: i.serial,
    customer: row.customer,
    vehicleModel: row.vehicle_model,
    shipDate: row.ship_date,
    warranty: warrantyInfo(row.ship_date, months, i.today),
    warrantyMonths: months ?? null,
    poNo: isStaff ? row.po_no : null,
    // Staff-only values live in side objects (shipment_internal / component_internal) that
    // only staff queries return; they are ignored here unless the viewer is staff.
    internalNote: isStaff ? (batch?.shipment?.shipment_internal?.note || null) : null,
    controllerNote: isStaff ? (ctrl.component_internal?.note || null) : null,
    controllerFwUrl: isStaff ? (ctrl.component_internal?.fw_prod_download_url || null) : null,
    controller: {
      model: row.model, partNo: row.part_no, hw: row.hw_version,
      fw: ctrl.fw_version ?? row.fw_version, param: ctrl.parameter_version ?? row.parameter_version,
      // Files recorded with this shipment. Shown to everyone who may see the vehicle: the OTA
      // (encrypted) firmware and the parameter file. Legacy rows hold '' instead of null.
      otaUrl: isHttps(ctrl.fw_ota_download_url) ? ctrl.fw_ota_download_url : null,
      paramUrl: isHttps(ctrl.parameter_download_url) ? ctrl.parameter_download_url : null,
    },
    parts: comps.filter((c) => c.component_type !== 'Controller').map((c) => ({
      label: PART_LABEL[c.component_type] || c.component_type,
      model: c.model, partNo: c.part_no,
      detail: [c.voltage, c.capacity].filter(Boolean).join(' / '),
    })),
    family,
    version: { state, latest, fixes },
    reports: i.vehicleIssues || [],
    batchIssueCount: (i.batchIssues || []).length,
    batchFixes: batchFixes(i.batchIssues || [], i.serial),
    componentId: row.component_id,
    // more than one shipment has this serial: the page says so and offers the others
    sharedSerial: (i.candidates || []).length > 1,
    deviceSn: i.unit?.device_sn && i.unit.device_sn !== i.serial ? i.unit.device_sn : null,
    rides: i.rides ? vehicleRides(i.rides, { staff: isStaff }) : null,   // null: not loaded (the page says so)
  };
}
