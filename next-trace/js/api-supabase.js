// REAL implementation of the data layer (Supabase). *** NOTHING BEHIND SIGN-IN HAS BEEN RUN ***
// Written against docs/WEB_REBUILD_DB.md and supabase/migrations/ (final schema, incl. the
// staff-only side tables of 000550). Only anonymous requests were ever sent to the real project
// (tests-live/anon-smoke.mjs). Every permission decision is made by the database (RLS).
//
// Shapes returned to the pages are identical to api-demo / demo-data.js:
//   staff     -> rows carry side objects: shipments.shipment_internal, components.component_internal,
//                version_releases.version_release_internal, issues.issue_internal (object or null)
//   customers -> those keys are absent, and the side tables are never requested.
import { beginSignIn, finishSignIn } from './google-auth.js';
import { callScript, toBase64, fromBase64 } from './photos.js';

// Pinned version; loaded only in real mode (demo mode never touches the network).
const SUPABASE_ESM = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

const must = ({ data, error }) => {
  if (error) { const e = new Error(error.message || String(error)); e.code = error.code; throw e; }
  return data;
};
// 1:1 side tables embed as an object (the FK is also the primary key); tolerate a one-element array.
const one = (x) => (Array.isArray(x) ? x[0] || null : x ?? null);

/** opts.createClient: tests inject a fake client; normally the pinned CDN build is loaded here. */
export async function createSupabaseImpl({ config, storage, loc, history, createClient: injected }) {
  const createClient = injected || (await import(SUPABASE_ESM)).createClient;
  const sb = createClient(config.supabaseUrl, config.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'implicit',
      ...(config.authStorageKey ? { storageKey: config.authStorageKey } : {}) },
  });
  let authError = null;
  // The session is shared with the ToolR App (config.authStorageKey). When the person changes here, the App's own
  // copy of the members row is about someone else: drop it, so the App asks the server instead of showing it.
  const forgetAppMember = () => {
    try { if (config.appMemberKey) globalThis.localStorage?.removeItem(config.appMemberKey); } catch { /* no storage */ }
  };

  // Returning from Google: the id_token is in the URL fragment. Remove it from the
  // address bar immediately, check `state`, then exchange it with Supabase.
  const ret = finishSignIn({ hash: loc.hash, storage });
  if (ret) {
    history.replaceState(null, '', loc.pathname + loc.search + (ret.back || '#/'));
    if (ret.error) authError = ret.error;
    else {
      forgetAppMember();
      const { error } = await sb.auth.signInWithIdToken({ provider: 'google', token: ret.idToken, nonce: ret.rawNonce });
      if (error) authError = error.message;
    }
  }

  let memberCache;
  const isStaffCache = () => !!memberCache && memberCache.status === 'active' && (memberCache.role === 'admin' || memberCache.role === 'endex');
  const staffNow = async () => {
    if (memberCache === undefined) await impl.getMember();
    return isStaffCache();
  };
  const impl = {
    mode: 'supabase',
    authError,

    async signIn() { await beginSignIn({ clientId: config.googleClientId, storage, loc }); },
    async signOut() { memberCache = undefined; forgetAppMember(); await sb.auth.signOut(); },

    // rpc current_member -> setof members (0 or 1 row)
    async getMember() {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return null;
      const rows = must(await sb.rpc('current_member'));
      memberCache = rows?.[0] || null;
      return memberCache;
    },

    async lookupSerial(sn) {
      return must(await sb.rpc('lookup_serial', { p_sn: sn, p_component_type: 'Controller' })) || [];
    },
    async getBatch(shipmentId) {
      const staff = await staffNow();   // customers never ask for the side tables
      const [s, c] = await Promise.all([
        sb.from('shipments').select(staff ? '*, shipment_internal(*)' : '*').eq('id', shipmentId).maybeSingle(),
        sb.from('components').select(staff ? '*, component_internal(*)' : '*').eq('shipment_id', shipmentId).order('component_type'),
      ]);
      const shipment = must(s);
      if (!shipment) return null;
      const components = must(c) || [];
      if (staff) {
        shipment.shipment_internal = one(shipment.shipment_internal);
        for (const x of components) x.component_internal = one(x.component_internal);
      }
      return { shipment, components };
    },
    async listModels() {
      return must(await sb.from('vehicle_model_info').select('*').order('vehicle_model')) || [];
    },
    async listReleasesForModel(model) {
      // version_vehicle_models -> version_releases (RLS hides what this person may not see)
      const staff = await staffNow();
      const rows = must(await sb.from('version_vehicle_models')
        .select(staff ? 'version_releases(*, version_release_internal(*))' : 'version_releases(*)').eq('vehicle_model', model)) || [];
      const rels = rows.map((r) => r.version_releases).filter(Boolean);
      if (staff) for (const r of rels) r.version_release_internal = one(r.version_release_internal);
      return rels;
    },
    async lookupKnownIssues({ model = null, code = null } = {}) {
      return must(await sb.rpc('lookup_known_issues', { p_vehicle_model: model, p_error_code: code })) || [];
    },
    async lookupSig(sig) {
      return must(await sb.from('hardware_sigs').select('*').eq('sig', sig).maybeSingle());
    },
    async listIssues({ onlyMine = false, limit = 100 } = {}) {
      let q = sb.from('issues').select(await issueSelect()).order('created_at_utc', { ascending: false }).limit(limit);
      if (onlyMine) {
        if (!memberCache) await this.getMember();
        q = q.eq('reporter_id', memberCache?.id);
      }
      return fixIssues(must(await q) || []);
    },
    async listIssuesForModel(customer, model) {
      // ASSUMPTION: issues.target_vehicle holds the vehicle model name (see report questions).
      return fixIssues(must(await sb.from('issues').select(await issueSelect()).eq('customer', customer).eq('target_vehicle', model)) || []);
    },
    async getIssue(id) {
      const staff = await staffNow();
      const issue = must(await sb.from('issues').select(await issueSelect()).eq('id', id).maybeSingle());
      if (!issue) return null;
      fixIssues([issue]);
      issue.internal_notes = null;
      if (staff) {
        issue.internal_notes = must(await sb.from('issue_internal_notes').select('*').eq('issue_id', id).order('created_at')) || [];
      }
      return issue;
    },
    // Staff only (policy issues_staff_update). Resolves to the row id, or null when no row was changed.
    async updateIssue(id, patch) {
      return must(await sb.from('issues').update(patch).eq('id', id).select('id').maybeSingle());
    },
    // Staff only (policy issue_internal_staff_all). One row per issue: UPDATE when it exists, else INSERT.
    // Resolves to the issue id, or null when nothing was written.
    async saveIssueInternal(id, patch, exists) {
      const row = { ...patch, updated_at: new Date().toISOString() };
      const q = exists
        ? sb.from('issue_internal').update(row).eq('issue_id', id)
        : sb.from('issue_internal').insert({ issue_id: id, ...row });
      return must(await q.select('issue_id').maybeSingle())?.issue_id ?? null;
    },
    // author_id is filled by the database (default auth.uid()); the policy requires it to be the caller.
    async addIssueNote(id, body) {
      must(await sb.from('issue_internal_notes').insert({ issue_id: id, body }));
    },
    // ---- 錄製紀錄: rpc list_recordings (SECURITY INVOKER, so RLS decides the rows; already sorted) ----
    // PostgREST returns at most 1000 rows per request, so page through (the function's ORDER BY ends with id).
    async listRecordings() {
      const out = [];
      for (let from = 0; from < 50000; from += 1000) {
        const rows = must(await sb.rpc('list_recordings').range(from, from + 999)) || [];
        out.push(...rows);
        if (rows.length < 1000) break;
      }
      return out;
    },
    // The recordings of one vehicle: the same function, narrowed to its controller serial(s).
    async listRecordingsOf(serials) {
      if (!serials.length) return [];
      return must(await sb.rpc('list_recordings').in('controller_sn', serials).order('started_at', { ascending: false, nullsFirst: false }).limit(200)) || [];
    },
    // public.units: one registered vehicle, by the label serial or by the serial the controller reports.
    async findUnit({ labelSn = null, deviceSn = null }) {
      const [col, v] = labelSn ? ['label_sn', labelSn] : ['device_sn', deviceSn];
      return must(await sb.from('units').select('label_sn, device_sn, component_id').eq(col, v).maybeSingle());
    },
    // Resolves to the deleted row's id, or null when nothing was deleted (RLS hides it / not allowed).
    // Only the index row goes; the Drive file is not touched.
    async deleteRecording(id) {
      const rows = must(await sb.from('recordings').delete().eq('id', id).select('id')) || [];
      return rows[0]?.id ?? null;
    },

    // ---- 帳號管理: members table (admin reads all; policies + guard trigger decide the rest) ----
    async listMembers() {
      return must(await sb.from('members').select('*').order('created_at')) || [];
    },
    // Resolves to the updated row, or null when no row was changed (RLS hides it / not allowed).
    async updateMember(id, patch) {
      return must(await sb.from('members').update(patch).eq('id', id).select().maybeSingle());
    },
    // distinct shipments.customer; PostgREST returns at most 1000 rows per request, so page through.
    async listCustomerNames() {
      const names = new Set();
      for (let from = 0; from < 50000; from += 1000) {
        const rows = must(await sb.from('shipments').select('customer').order('id').range(from, from + 999)) || [];
        for (const r of rows) if (r.customer) names.add(r.customer);
        if (rows.length < 1000) break;
      }
      return [...names].sort((a, b) => a.localeCompare(b));
    },
    // view controllers_missing_product_line: rows only for admin/endex, empty for everybody else
    async listControllersMissingProductLine() {
      return must(await sb.from('controllers_missing_product_line').select('*').order('ship_date', { ascending: false }).limit(500)) || [];
    },

    async createIssue(p) {
      // Only report content is sent: status / reporter / assignee are set by the database.
      const row = {
        customer: p.customer, target_sn: p.target_sn || null, target_vehicle: p.target_vehicle || null,
        target_ship_date: p.target_ship_date || null, usage_scenario: p.usage_scenario || null,
        issue_phenomenon: p.issue_phenomenon || null, category: p.category || null, entry_path: p.entry_path,
        product_line: p.product_line || null, error_codes: p.error_codes || [], reported_fw_version: p.reported_fw_version || null,
      };
      const { id } = must(await sb.from('issues').insert(row).select('id').single());
      if (p.attachments?.length) {
        must(await sb.from('issue_attachments').insert(p.attachments.map((a) => ({ issue_id: id, url: a.url, name: a.name || '', kind: a.kind || 'other' }))));
      }
      return { id };
    },
  };

  // Photos go through the upload script, as the signed-in person (a fresh access token for each request).
  if (config.photoScriptUrl) {
    const send = async (body) => {
      const { data: { session } } = await sb.auth.getSession();
      if (!session?.access_token) throw new Error('登入已經過期，請重新整理頁面再登入一次。');
      return callScript(config.photoScriptUrl, { ...body, auth: session.access_token });
    };
    impl.uploadIssuePhoto = async (issueId, { name, blob }) => { await send({ action: 'issuephoto', issue: issueId, name, data: await toBase64(blob) }); };
    impl.loadIssuePhoto = async (a) => { const r = await send({ action: 'issuephotoget', attachment: a.id }); return fromBase64(r.data, 'image/jpeg'); };
  }

  // issues: customers get the report + its attachments; staff also get issue_internal (internal_ref, assignee_id).
  async function issueSelect() {
    return (await staffNow()) ? '*, issue_attachments(*), issue_internal(*)' : '*, issue_attachments(*)';
  }
  function fixIssues(rows) {
    for (const i of rows) {
      i.issue_attachments = i.issue_attachments || [];
      if (isStaffCache()) i.issue_internal = one(i.issue_internal);
    }
    return rows;
  }
  return impl;
}
