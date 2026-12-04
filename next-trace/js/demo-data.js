// Fake data + an in-memory "backend" that follows the SAME visibility rules as the
// real database (see docs/WEB_REBUILD_DB.md section 4). No DOM, no network.
// All people, companies, links and serials here are invented.
import { rowContainsSerial } from './logic.js';

export const DEMO_ROLES = [
  { key: 'a', label: '客戶 A' },
  { key: 'b', label: '客戶 B' },
  { key: 'staff', label: 'Endex 內部' },
  { key: 'pending', label: '等待核准' },
  { key: 'rejected', label: '已停用' },
  { key: 'anon', label: '未登入' },
];

const drive = (id) => `https://drive.google.com/file/d/demo-${id}/view`;

/** A fresh copy of all demo tables (column names follow the real tables). */
export function createDemoStore() {
  const members = {
    a: { id: 'm-a', email: 'wang@a-bike.example', display_name: '王小明（A 車業）', role: 'customer', status: 'active', customer_scope: ['A 車業'], can_write_vehicle: false },
    b: { id: 'm-b', email: 'lin@b-motor.example', display_name: '林小華（B 電動）', role: 'customer', status: 'active', customer_scope: ['B 電動'], can_write_vehicle: false },
    staff: { id: 'm-staff', email: 'support@endex.example', display_name: 'Endex 工程師', role: 'endex', status: 'active', customer_scope: [], can_write_vehicle: true },
    pending: { id: 'm-pending', email: 'newbie@a-bike.example', display_name: '新同事', role: 'customer', status: 'pending', customer_scope: [], can_write_vehicle: false },
    rejected: { id: 'm-rej', email: 'old@b-motor.example', display_name: '離職同事', role: 'customer', status: 'disabled', customer_scope: ['B 電動'], can_write_vehicle: false },
  };

  const hardware_sigs = [
    { sig: 'ENEBDV01', product_line: 'uart', connection: 'toola', rated_power: '500 W' },
    { sig: 'ENEBDV11', product_line: 'uart', connection: 'toola', rated_power: '1 kW' },
    { sig: 'ENEBDV02', product_line: 'can', connection: 'toolb', rated_power: '500 W' },
    { sig: 'ENEBDV12', product_line: 'can', connection: 'toolb', rated_power: '1 kW' },
    { sig: 'ENEBDV04', product_line: 'schaca', connection: 'toolb', rated_power: null },
  ];

  // One batch = one shipment + one component row per part type (each with its own serial range).
  const batch = (sid, o) => {
    const rows = [
      ['Controller', o.ctrl.model, o.ctrl.range, { hw_version: o.ctrl.hw, fw_version: o.ctrl.fw, parameter_version: o.ctrl.param, sig: o.ctrl.sig ?? null, product_line: o.ctrl.line ?? null }],
      ['Battery', o.battery, o.batRange, { voltage: '36 V', capacity: '10.4 Ah' }],
      ['Motor', o.motor, o.motRange, {}],
      ['Sensor', o.sensor, o.senRange, {}],
      ['Display', o.display, o.disRange, {}],
    ];
    return rows.map(([type, model, range, extra], i) => ({
      id: `c-${sid}-${i}`, shipment_id: sid, component_type: type, part_no: `${type.slice(0, 3).toUpperCase()}-${sid.slice(-1)}0${i}`,
      model, sn_start: range[0], sn_end: range[1], quantity: 40, warranty_months: o.warranty,
      hw_version: null, fw_version: null, parameter_version: null, sig: null, product_line: null,
      voltage: null, capacity: null, ...extra,
    }));
  };
  const shipments = [
    { id: 's1', ship_date: '2025-09-10', customer: 'A 車業', vehicle_model: 'AX-500 城市車', po_no: 'PO-A-2509', version: 'V1', note: '第一批，客戶要求加貼序號標籤' },
    { id: 's2', ship_date: '2026-06-25', customer: 'A 車業', vehicle_model: 'AX-C1 輕跨', po_no: 'PO-A-2606', version: 'V1', note: null },
    { id: 's3', ship_date: '2025-03-02', customer: 'B 電動', vehicle_model: 'BX-1000 貨運', po_no: 'PO-B-2503', version: 'V1', note: '保固 12 個月' },
    { id: 's4', ship_date: '2026-09-15', customer: 'B 電動', vehicle_model: 'BX-S2 都會', po_no: 'PO-B-2609', version: 'V1', note: null },
    { id: 's5', ship_date: '2026-01-12', customer: 'C 自行車', vehicle_model: 'CX-9 通勤', po_no: 'PO-C-2601', version: 'V1', note: '舊資料，尚未補上硬體識別' },
  ];
  const components = [
    ...batch('s1', { warranty: 24, battery: 'BAT-36V10', batRange: ['B2509-0001', 'B2509-0050'], motor: 'MOT-250H', motRange: ['M250901', 'M250950'], sensor: 'SEN-T1', senRange: ['T0910-001', 'T0910-050'], display: 'DSP-LCD3', disRange: ['D0910-001', 'D0910-050'],
      ctrl: { model: 'CTL-U500', range: ['20250910-001', '20250910-050'], hw: 'ENEBDV01-R3', fw: 'UC1.2.0', param: 'P1.0', sig: 'ENEBDV01', line: 'uart' } }),
    ...batch('s2', { warranty: 24, battery: 'BAT-36V13', batRange: ['B2606-0001', 'B2606-0040'], motor: 'MOT-350M', motRange: ['M260601', 'M260640'], sensor: 'SEN-T2', senRange: ['T0625-001', 'T0625-040'], display: 'DSP-OLED1', disRange: ['D0625-001', 'D0625-040'],
      ctrl: { model: 'CTL-C500', range: ['260625001', '260625040'], hw: 'ENEBDV02-R2', fw: 'CA2.0.1', param: 'P2.0', sig: 'ENEBDV02', line: 'can' } }),
    ...batch('s3', { warranty: 12, battery: 'BAT-48V20', batRange: ['B2503-0001', 'B2503-0030'], motor: 'MOT-1000H', motRange: ['M250301', 'M250330'], sensor: 'SEN-T1', senRange: ['T0302-001', 'T0302-030'], display: 'DSP-LCD3', disRange: ['D0302-001', 'D0302-030'],
      ctrl: { model: 'CTL-U1000', range: ['20250302-001', '20250302-030'], hw: 'ENEBDV11-R1', fw: 'UC1.0.4', param: 'P1.0', sig: 'ENEBDV11', line: 'uart' } }),
    ...batch('s4', { warranty: 24, battery: 'BAT-36V13', batRange: ['B2609-0001', 'B2609-0025'], motor: 'MOT-350M', motRange: ['M260901', 'M260925'], sensor: 'SEN-T2', senRange: ['T0915-001', 'T0915-025'], display: 'DSP-OLED1', disRange: ['D0915-001', 'D0915-025'],
      ctrl: { model: 'CTL-S400', range: ['260915001', '260915025'], hw: 'ENEBDV04-R1', fw: 'SC1.0.0', param: 'P1.0', sig: 'ENEBDV04', line: 'schaca' } }),
    ...batch('s5', { warranty: 24, battery: 'BAT-36V10', batRange: ['B2601-0001', 'B2601-0010'], motor: 'MOT-250H', motRange: ['M260101', 'M260110'], sensor: 'SEN-T1', senRange: ['T0112-001', 'T0112-010'], display: 'DSP-LCD3', disRange: ['D0112-001', 'D0112-010'],
      ctrl: { model: 'CTL-X', range: ['260112001', '260112010'], hw: '舊版', fw: 'UC1.1.0', param: 'P1.0' } }),
  ];

  const version_releases = [
    { id: 'r1', release_type: '韌體', version_number: 'V1.3', release_date: '2026-10-20', fw_production_version: 'UC1.3.0', fw_production_download_url: drive('uc130-prod'), fw_update_download_url: drive('uc130-upd'), parameter_version: 'P1.1', parameter_download_url: drive('p11'), hardware_version: null, hardware_download_url: null, release_notes: '修正低速起步時偶發出現 E21 的問題。', is_active: true },
    { id: 'r0', release_type: '韌體', version_number: 'V1.2', release_date: '2025-08-20', fw_production_version: 'UC1.2.0', fw_production_download_url: drive('uc120-prod'), fw_update_download_url: null, parameter_version: 'P1.0', parameter_download_url: null, hardware_version: null, hardware_download_url: null, release_notes: '量產版本。', is_active: true },
    { id: 'rx', release_type: '韌體', version_number: 'V1.4-beta', release_date: '2026-11-30', fw_production_version: 'UC1.4.0', fw_production_download_url: drive('uc140-beta'), fw_update_download_url: null, release_notes: '測試中，尚未下架或公開。', is_active: false },
    { id: 'r2', release_type: '韌體', version_number: 'V2.0.1', release_date: '2026-06-01', fw_production_version: 'CA2.0.1', fw_production_download_url: drive('ca201'), fw_update_download_url: drive('ca201-upd'), parameter_version: 'P2.0', parameter_download_url: null, release_notes: '量產版本。', is_active: true },
    { id: 'r3', release_type: '韌體', version_number: 'V1.0.4', release_date: '2025-02-10', fw_production_version: 'UC1.0.4', fw_production_download_url: drive('uc104'), fw_update_download_url: null, release_notes: '量產版本。', is_active: true },
    { id: 'r4', release_type: '韌體', version_number: 'V1.1.0', release_date: '2025-11-05', fw_production_version: 'UC1.1.0', fw_production_download_url: drive('uc110'), fw_update_download_url: drive('uc110-upd'), release_notes: '修正顯示器偶發黑屏。', is_active: true },
    { id: 'r5', release_type: '韌體', version_number: 'V1.0', release_date: '2026-01-05', fw_production_version: 'UC1.1.0', fw_production_download_url: drive('x'), release_notes: '只有 Endex 內部看得到（沒有列任何車型）。', is_active: true },
  ];
  const version_vehicle_models = [
    { version_release_id: 'r1', vehicle_model: 'AX-500 城市車' },
    { version_release_id: 'r0', vehicle_model: 'AX-500 城市車' },
    { version_release_id: 'rx', vehicle_model: 'AX-500 城市車' },
    { version_release_id: 'r2', vehicle_model: 'AX-C1 輕跨' },
    { version_release_id: 'r3', vehicle_model: 'BX-1000 貨運' },
    { version_release_id: 'r4', vehicle_model: 'CX-9 通勤' },
  ];

  const known_issues = [
    { id: 'k1', code: 'UART-008', product_line: 'uart', title: '低速起步偶發 E21', description: '低速起步時儀表偶發顯示 E21，放開再騎又正常。', advice: '請更新到 UC1.3.0 以上；更新前可先重新插拔控制器接頭。', error_codes: ['E21'], vehicle_models: ['AX-500 城市車'], affected_fw_versions: 'UC1.2.0 以下', status: 'fixed', fixed_release_id: 'r1', fixed_fw_version: 'UC1.3.0', is_public: true },
    { id: 'k2', code: 'CAN-020', product_line: 'can', title: '長時間爬坡後 E35', description: '連續爬坡後出現 E35 並降低助力。', advice: '目前還在查原因；請記下發生時的環境溫度並回報。', error_codes: ['E35'], vehicle_models: [], affected_fw_versions: 'CA2.0.x', status: 'investigating', fixed_release_id: null, fixed_fw_version: null, is_public: true },
    { id: 'k3', code: 'UART-015', product_line: 'uart', title: '（內部）E40 與接頭鍍層有關', description: '內部調查中。', advice: '', error_codes: ['E40'], vehicle_models: ['BX-1000 貨運'], affected_fw_versions: '', status: 'fixed', fixed_release_id: 'r3', fixed_fw_version: 'UC1.0.4', is_public: false },
    { id: 'k4', code: 'UART-020', product_line: 'uart', title: '重載時 E12', description: '載重爬坡時出現 E12。', advice: '更新韌體後請重新載入參數。', error_codes: ['E12'], vehicle_models: ['BX-1000 貨運'], affected_fw_versions: 'UC1.0.x', status: 'fixed', fixed_release_id: 'r3', fixed_fw_version: 'UC1.0.4', is_public: true },
  ];

  const issues = [
    { id: 'i1', reporter_id: 'm-a', reporter_name: '王小明（A 車業）', reporter_role: 'customer', customer: 'A 車業', created_at_utc: '2026-11-02T03:10:00Z', status: 'resolved', target_sn: '20250910-017', target_vehicle: 'AX-500 城市車', target_ship_date: '2025-09-10', usage_scenario: '上班通勤，低速起步', issue_phenomenon: '起步時儀表跳 E21，過一下又正常', category: '儀表顯示異常', entry_path: 'manual', product_line: 'uart', error_codes: ['E21'], reported_fw_version: 'UC1.2.0', engineer_judgment: '確認為已知問題 UART-008。', handling_method: '請更新到 UC1.3.0。', judgment_remarks: null, internal_ref: 'UART-008', fixed_in_version: 'UC1.3.0', issue_attachments: [] },
    { id: 'i2', reporter_id: 'm-a', reporter_name: '王小明（A 車業）', reporter_role: 'customer', customer: 'A 車業', created_at_utc: '2026-11-20T08:00:00Z', status: 'in_progress', target_sn: '260625012', target_vehicle: 'AX-C1 輕跨', target_ship_date: '2026-06-25', usage_scenario: '山區送貨，連續爬坡', issue_phenomenon: '爬坡十分鐘後 E35，助力變小', category: '沒有助力／助力異常', entry_path: 'ble', product_line: 'can', error_codes: ['E35'], reported_fw_version: 'CA2.0.1', engineer_judgment: '已和 CAN-020 合併追蹤。', handling_method: null, judgment_remarks: null, internal_ref: 'CAN-020', fixed_in_version: null, issue_attachments: [{ url: drive('log1'), name: '錄製檔', kind: 'log' }] },
    { id: 'i3', reporter_id: 'm-a2', reporter_name: '陳大文（A 車業）', reporter_role: 'customer', customer: 'A 車業', created_at_utc: '2026-11-28T02:00:00Z', status: 'waiting_customer', target_sn: null, target_vehicle: 'AX-500 城市車', target_ship_date: null, usage_scenario: '客戶退回的車', issue_phenomenon: '偶爾沒反應', category: '無法啟動／沒電', entry_path: 'manual', product_line: 'uart', error_codes: [], reported_fw_version: null, engineer_judgment: null, handling_method: '請提供出貨日期或序號，才能確認是哪一批。', judgment_remarks: null, internal_ref: null, fixed_in_version: null, issue_attachments: [] },
    { id: 'i4', reporter_id: 'm-b', reporter_name: '林小華（B 電動）', reporter_role: 'customer', customer: 'B 電動', created_at_utc: '2026-12-01T05:00:00Z', status: 'new', target_sn: '20250302-005', target_vehicle: 'BX-1000 貨運', target_ship_date: '2025-03-02', usage_scenario: '載貨', issue_phenomenon: '重載會斷電', category: '突然斷電', entry_path: 'manual', product_line: 'uart', error_codes: ['E12'], reported_fw_version: 'UC1.0.4', engineer_judgment: null, handling_method: null, judgment_remarks: null, internal_ref: null, fixed_in_version: null, issue_attachments: [] },
    { id: 'i5', reporter_id: 'm-c', reporter_name: '周老闆（C 自行車）', reporter_role: 'customer', customer: 'C 自行車', created_at_utc: '2026-12-02T05:00:00Z', status: 'new', target_sn: '260112003', target_vehicle: 'CX-9 通勤', target_ship_date: '2026-01-12', usage_scenario: '', issue_phenomenon: '顯示器黑屏', category: '儀表顯示異常', entry_path: 'manual', product_line: null, error_codes: [], reported_fw_version: null, engineer_judgment: null, handling_method: null, judgment_remarks: null, internal_ref: null, fixed_in_version: null, issue_attachments: [] },
  ];
  const issue_internal_notes = [
    { issue_id: 'i1', body: '客戶 A 的第一批；已通知業務。', author: 'Endex 工程師', created_at: '2026-11-03T01:00:00Z' },
    { issue_id: 'i2', body: '懷疑馬達溫升，待要錄製檔。', author: 'Endex 工程師', created_at: '2026-11-21T01:00:00Z' },
  ];
  return { members, hardware_sigs, shipments, components, version_releases, version_vehicle_models, known_issues, issues, issue_internal_notes, seq: 100 };
}

const clone = (x) => JSON.parse(JSON.stringify(x));
const tick = () => Promise.resolve();

/**
 * The fake backend. `getRole()` returns one of DEMO_ROLES keys.
 * Every read goes through the same checks the database policies make.
 */
export function createDemoBackend(getRole) {
  let store = createDemoStore();
  const me = () => { const r = getRole(); return r === 'anon' ? null : store.members[r] || null; };
  const isStaff = (m) => !!m && m.status === 'active' && (m.role === 'admin' || m.role === 'endex');
  // The full firmware image is for production-line burning: Endex staff only.
  // Everyone else only gets the encrypted OTA/update file. The real database must enforce the same rule.
  const forViewer = (rel) => { if (rel && !isStaff(me())) rel.fw_production_download_url = null; return rel; };
  const isCustomer = (m) => !!m && m.status === 'active' && m.role === 'customer';

  // --- what the caller may read (RLS) ---
  const shipmentsVisible = () => {
    const m = me();
    if (isStaff(m)) return store.shipments;
    if (isCustomer(m)) return store.shipments.filter((s) => m.customer_scope.includes(s.customer));
    return [];
  };
  const ownModels = () => new Set(shipmentsVisible().map((s) => s.vehicle_model));
  const componentsVisible = () => {
    const ids = new Set(shipmentsVisible().map((s) => s.id));
    return store.components.filter((c) => ids.has(c.shipment_id));
  };
  const releaseVisible = (r) => {
    const m = me();
    if (isStaff(m)) return true;
    if (!isCustomer(m) || !r.is_active) return false;
    const own = ownModels();
    return store.version_vehicle_models.some((v) => v.version_release_id === r.id && own.has(v.vehicle_model));
  };
  const knownIssuesVisible = () => {
    const m = me();
    if (isStaff(m)) return store.known_issues;
    if (!isCustomer(m)) return [];
    const own = ownModels();
    return store.known_issues.filter((k) => k.is_public && (k.vehicle_models.length === 0 || k.vehicle_models.some((v) => own.has(v))));
  };
  const issuesVisible = () => {
    const m = me();
    if (isStaff(m)) return store.issues;
    if (isCustomer(m)) return store.issues.filter((i) => i.customer && m.customer_scope.includes(i.customer));
    return [];
  };
  const sigOf = (c) => store.hardware_sigs.find((h) => h.sig === c.sig);

  return {
    mode: 'demo',
    reset() { store = createDemoStore(); },

    async getMember() { await tick(); const m = me(); return m ? clone(m) : null; },

    // rpc('lookup_serial')
    async lookupSerial(sn) {
      await tick();
      const ships = new Map(shipmentsVisible().map((s) => [s.id, s]));
      return componentsVisible()
        .filter((c) => c.component_type === 'Controller' && rowContainsSerial(c, sn))
        .map((c) => {
          const s = ships.get(c.shipment_id);
          return {
            component_id: c.id, shipment_id: s.id, component_type: c.component_type, part_no: c.part_no, model: c.model,
            hw_version: c.hw_version, fw_version: c.fw_version, parameter_version: c.parameter_version,
            sn_start: c.sn_start, sn_end: c.sn_end, quantity: c.quantity, warranty_months: c.warranty_months,
            ship_date: s.ship_date, customer: s.customer, vehicle_model: s.vehicle_model, po_no: s.po_no, shipment_version: s.version,
          };
        })
        .sort((x, y) => String(y.ship_date).localeCompare(String(x.ship_date)));
    },

    // shipments row + its components (same batch)
    async getBatch(shipmentId) {
      await tick();
      const s = shipmentsVisible().find((x) => x.id === shipmentId);
      if (!s) return null;
      return clone({ shipment: s, components: componentsVisible().filter((c) => c.shipment_id === shipmentId) });
    },

    // view vehicle_model_info
    async listModels() {
      await tick();
      const out = new Map();
      for (const s of shipmentsVisible()) {
        const key = `${s.customer}\u0000${s.vehicle_model}`;
        const o = out.get(key) || { customer: s.customer, vehicle_model: s.vehicle_model, product_lines: new Set(), connections: new Set(), unknown: false, n: 0 };
        for (const c of componentsVisible().filter((c) => c.shipment_id === s.id && c.component_type === 'Controller')) {
          o.n++;
          if (c.product_line) o.product_lines.add(c.product_line); else o.unknown = true;
          const h = sigOf(c);
          if (h) o.connections.add(h.connection);
        }
        out.set(key, o);
      }
      return [...out.values()].map((o) => ({
        customer: o.customer, vehicle_model: o.vehicle_model,
        product_lines: [...o.product_lines].sort(), connections: [...o.connections].sort(),
        has_unknown_line: o.n === 0 || o.unknown, controller_rows: o.n,
      })).sort((a, b) => a.vehicle_model.localeCompare(b.vehicle_model));
    },

    // version_vehicle_models -> version_releases
    async listReleasesForModel(model) {
      await tick();
      const ids = new Set(store.version_vehicle_models.filter((v) => v.vehicle_model === model).map((v) => v.version_release_id));
      return clone(store.version_releases.filter((r) => ids.has(r.id) && releaseVisible(r))).map(forViewer);
    },

    // rpc('lookup_known_issues') : same filters as the SQL function
    async lookupKnownIssues({ model = null, code = null } = {}) {
      await tick();
      const models = await this.listModels();
      const lines = new Set(models.filter((i) => i.vehicle_model === model).flatMap((i) => i.product_lines));
      const modelKnown = lines.size > 0;
      const c = code ? String(code).trim().toUpperCase() : null;
      return clone(knownIssuesVisible()
        .filter((k) => model == null || k.vehicle_models.includes(model) ||
          (k.vehicle_models.length === 0 && (lines.has(k.product_line) || !modelKnown)))
        .filter((k) => c == null || k.error_codes.some((e) => String(e).trim().toUpperCase() === c))
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((k) => {
          const r = k.fixed_release_id ? store.version_releases.find((x) => x.id === k.fixed_release_id && releaseVisible(x)) : null;
          return {
            id: k.id, code: k.code, product_line: k.product_line, title: k.title, description: k.description, advice: k.advice,
            error_codes: k.error_codes, vehicle_models: k.vehicle_models, affected_fw_versions: k.affected_fw_versions,
            status: k.status, fixed_fw_version: k.fixed_fw_version, fixed_release_id: k.fixed_release_id,
            release_type: r?.release_type ?? null, release_version_number: r?.version_number ?? null, release_date: r?.release_date ?? null,
            fw_production_version: r?.fw_production_version ?? null, fw_production_download_url: isStaff(me()) ? (r?.fw_production_download_url ?? null) : null,
            fw_update_download_url: r?.fw_update_download_url ?? null, parameter_version: r?.parameter_version ?? null,
            parameter_download_url: r?.parameter_download_url ?? null, hardware_version: r?.hardware_version ?? null,
            hardware_download_url: r?.hardware_download_url ?? null, release_notes: r?.release_notes ?? null,
          };
        }));
    },

    // hardware_sigs (readable by active members)
    async lookupSig(sig) {
      await tick();
      const m = me();
      if (!isStaff(m) && !isCustomer(m)) return null;
      const h = store.hardware_sigs.find((x) => x.sig.toUpperCase() === String(sig).trim().toUpperCase());
      return h ? clone(h) : null;
    },

    async listIssues({ onlyMine = false, limit = 100 } = {}) {
      await tick();
      const m = me();
      return clone(issuesVisible()
        .filter((i) => !onlyMine || (m && i.reporter_id === m.id))
        .sort((a, b) => b.created_at_utc.localeCompare(a.created_at_utc))
        .slice(0, limit));
    },
    async listIssuesForModel(customer, model) {
      await tick();
      return clone(issuesVisible().filter((i) => i.customer === customer && i.target_vehicle === model));
    },
    async getIssue(id) {
      await tick();
      const i = issuesVisible().find((x) => x.id === id);
      if (!i) return null;
      const out = clone(i);
      out.internal_notes = isStaff(me()) ? clone(store.issue_internal_notes.filter((n) => n.issue_id === id)) : null;
      return out;
    },
    async createIssue(p) {
      await tick();
      const m = me();
      if (!isStaff(m) && !isCustomer(m)) throw new Error('沒有權限送出回報');
      if (isCustomer(m) && !(p.customer && m.customer_scope.includes(p.customer))) throw new Error('這個客戶不在你的範圍內');
      for (const a of p.attachments || []) if (!/^https:\/\/\S+$/i.test(a.url)) throw new Error('附件連結必須是 https');
      const id = `i${++store.seq}`;
      store.issues.push({
        id, reporter_id: m.id, reporter_name: m.display_name, reporter_role: m.role, customer: p.customer || null,
        created_at_utc: new Date().toISOString(), status: 'new',          // status is forced by the database
        target_sn: p.target_sn || null, target_vehicle: p.target_vehicle || null, target_ship_date: p.target_ship_date || null,
        usage_scenario: p.usage_scenario || '', issue_phenomenon: p.issue_phenomenon || '', category: p.category || null,
        entry_path: p.entry_path, product_line: p.product_line || null, error_codes: p.error_codes || [],
        reported_fw_version: p.reported_fw_version || null, engineer_judgment: null, handling_method: null, judgment_remarks: null,
        internal_ref: null, fixed_in_version: null, issue_attachments: clone(p.attachments || []),
      });
      return { id };
    },
  };
}
