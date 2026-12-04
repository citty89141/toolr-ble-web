// REAL implementation of the data layer (Supabase). *** UNTESTED ***
// Written against docs/WEB_REBUILD_DB.md and supabase/migrations/; the real project is
// not configured yet, so nothing here has ever run against a live database.
// Every permission decision is made by the database (RLS); this file only asks.
import { beginSignIn, finishSignIn } from './google-auth.js';

// Pinned version; loaded only in real mode (demo mode never touches the network).
const SUPABASE_ESM = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

const must = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };

export async function createSupabaseImpl({ config, storage, loc, history }) {
  const { createClient } = await import(SUPABASE_ESM);
  const sb = createClient(config.supabaseUrl, config.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'implicit' },
  });
  let authError = null;

  // Returning from Google: the id_token is in the URL fragment. Remove it from the
  // address bar immediately, check `state`, then exchange it with Supabase.
  const ret = finishSignIn({ hash: loc.hash, storage });
  if (ret) {
    history.replaceState(null, '', loc.pathname + loc.search + (ret.back || '#/'));
    if (ret.error) authError = ret.error;
    else {
      const { error } = await sb.auth.signInWithIdToken({ provider: 'google', token: ret.idToken, nonce: ret.rawNonce });
      if (error) authError = error.message;
    }
  }

  let memberCache;
  return {
    mode: 'supabase',
    authError,

    async signIn() { await beginSignIn({ clientId: config.googleClientId, storage, loc }); },
    async signOut() { memberCache = undefined; await sb.auth.signOut(); },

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
      const [s, c] = await Promise.all([
        sb.from('shipments').select('*').eq('id', shipmentId).maybeSingle(),
        sb.from('components').select('*').eq('shipment_id', shipmentId).order('component_type'),
      ]);
      const shipment = must(s);
      return shipment ? { shipment, components: must(c) || [] } : null;
    },
    async listModels() {
      return must(await sb.from('vehicle_model_info').select('*').order('vehicle_model')) || [];
    },
    async listReleasesForModel(model) {
      // version_vehicle_models -> version_releases (RLS hides what this person may not see)
      const rows = must(await sb.from('version_vehicle_models').select('version_releases(*)').eq('vehicle_model', model)) || [];
      return rows.map((r) => r.version_releases).filter(Boolean);
    },
    async lookupKnownIssues({ model = null, code = null } = {}) {
      return must(await sb.rpc('lookup_known_issues', { p_vehicle_model: model, p_error_code: code })) || [];
    },
    async lookupSig(sig) {
      return must(await sb.from('hardware_sigs').select('*').eq('sig', sig).maybeSingle());
    },
    async listIssues({ onlyMine = false, limit = 100 } = {}) {
      let q = sb.from('issues').select('*').order('created_at_utc', { ascending: false }).limit(limit);
      if (onlyMine) {
        if (!memberCache) await this.getMember();
        q = q.eq('reporter_id', memberCache?.id);
      }
      return must(await q) || [];
    },
    async listIssuesForModel(customer, model) {
      // ASSUMPTION: issues.target_vehicle holds the vehicle model name (see report questions).
      return must(await sb.from('issues').select('*').eq('customer', customer).eq('target_vehicle', model)) || [];
    },
    async getIssue(id) {
      const issue = must(await sb.from('issues').select('*, issue_attachments(*)').eq('id', id).maybeSingle());
      if (!issue) return null;
      issue.issue_attachments = issue.issue_attachments || [];
      issue.internal_notes = null;
      if (memberCache && (memberCache.role === 'admin' || memberCache.role === 'endex')) {
        issue.internal_notes = must(await sb.from('issue_internal_notes').select('*').eq('issue_id', id)) || [];
      }
      return issue;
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
}
