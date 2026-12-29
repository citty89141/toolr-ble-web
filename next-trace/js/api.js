// The one data layer used by every page. Two implementations hide behind it:
//   demo     -> api-demo.js      (fake data, default while config.js is empty)
//   supabase -> api-supabase.js  (real database; 2026-12-08: sign-in, serial lookup, vehicle page and
//                                 admin lists seen working as admin. Not yet tried: approving a member,
//                                 a customer account, sending a report)
// Functions here are the same in both modes.
import { isDemoMode, buildVehicleView, pickBatch, issueInBatch, normalizeSerial, isStaffMember, canOpenAdmin, canDeleteRecording, issueReplyPatch, issueInternalPatch, plainError } from './logic.js';
import { planMemberChange, explainMemberError } from './admin-logic.js';
import { createDemoImpl } from './api-demo.js';

/** opts: { config, search, storage, loc, history } */
export async function createApi(opts) {
  const demo = isDemoMode(opts.config, opts.search, opts.loc?.hostname ?? 'localhost');
  let impl;
  if (demo) impl = createDemoImpl(opts.storage);
  else {
    const { createSupabaseImpl } = await import('./api-supabase.js'); // CDN import happens only here
    impl = await createSupabaseImpl(opts);
  }

  const api_ = {
    mode: impl.mode,
    isDemo: demo,
    demo: demo ? impl : null,
    authError: impl.authError || null,

    getMember: () => impl.getMember(),
    signIn: () => impl.signIn(),
    signOut: () => impl.signOut(),
    lookupSerial: (sn) => impl.lookupSerial(normalizeSerial(sn)),
    listModels: () => impl.listModels(),
    lookupKnownIssues: (args) => impl.lookupKnownIssues(args),
    lookupSig: (sig) => impl.lookupSig(sig),
    getIssue: (id) => impl.getIssue(id),
    createIssue: (payload) => impl.createIssue(payload),
    /** Can photos be added to a report here? (the upload script's address is set) */
    canPhoto: !!impl.uploadIssuePhoto,
    uploadIssuePhoto: (issueId, photo) => impl.uploadIssuePhoto(issueId, photo),
    /** One issue_attachments row of kind photo -> Blob */
    loadIssuePhoto: (attachment) => impl.loadIssuePhoto(attachment),
    /** onlyMine: only the signed-in person's own reports (home page). */
    listMyIssues: (args) => impl.listIssues(args),
    /**
     * Staff answer a report: { status?, engineer_judgment?, handling_method?, fixed_in_version? }.
     * Only the columns that changed are sent. Resolves to { changed: [column, ...] }.
     * seen: the report as the form showed it. Then only what the person edited in the form is sent, so a
     * column someone else changed meanwhile is not overwritten with the old value the form still holds.
     * (The database decides: policy issues_staff_update. The check here only gives a clear message.)
     * Errors are thrown as plain Chinese sentences.
     */
    async replyToIssue(id, want, { seen = null } = {}) {
      try {
        if (!isStaffMember(await impl.getMember())) throw new Error('沒有權限：只有 Endex 員工可以回覆回報。');
        let ask = want || {};
        if (seen) {
          const edited = issueReplyPatch(ask, seen);
          if (edited.error) throw new Error(edited.error);
          ask = Object.fromEntries(Object.keys(edited.patch).map((k) => [k, want[k]]));
          if (!Object.keys(ask).length) return { changed: [] };
        }
        const current = await impl.getIssue(id);
        if (!current) throw new Error('找不到這筆回報（可能已經被刪除）。');
        const { patch, error } = issueReplyPatch(ask, current);
        if (error) throw new Error(error);
        const changed = Object.keys(patch);
        if (changed.length && !(await impl.updateIssue(id, patch))) throw new Error('沒有更新到任何資料（沒有權限，或這筆回報已不存在）。');
        return { changed };
      } catch (e) { throw new Error(plainError(e, '儲存失敗，請稍後再試。')); }
    },
    /**
     * Staff set the internal problem id and the assignee of a report (table issue_internal; customers never read
     * it). want: { internal_ref?, assignee_id? }; seen: the issue as the form showed it (only what was edited in
     * the form is sent, like replyToIssue). staffIds: the people the form offered. Resolves to { changed }.
     */
    async setIssueInternal(id, want, { seen = null, staffIds = null } = {}) {
      try {
        if (!isStaffMember(await impl.getMember())) throw new Error('沒有權限：只有 Endex 員工可以填內部問題編號和負責人。');
        let ask = want || {};
        if (seen) {
          const edited = issueInternalPatch(ask, seen.issue_internal, staffIds);
          if (edited.error) throw new Error(edited.error);
          ask = Object.fromEntries(Object.keys(edited.patch).map((k) => [k, want[k]]));
          if (!Object.keys(ask).length) return { changed: [] };
        }
        const current = await impl.getIssue(id);
        if (!current) throw new Error('找不到這筆回報（可能已經被刪除）。');
        const { patch, error } = issueInternalPatch(ask, current.issue_internal, staffIds);
        if (error) throw new Error(error);
        const changed = Object.keys(patch);
        if (changed.length && !(await impl.saveIssueInternal(id, patch, !!current.issue_internal))) {
          throw new Error('沒有更新到任何資料（沒有權限，或這筆回報已不存在）。');
        }
        return { changed };
      } catch (e) { throw new Error(plainError(e, '儲存失敗，請稍後再試。')); }
    },
    /**
     * Who can be picked as assignee: the active Endex staff this person may read. An admin reads every member;
     * other staff read only their own row (policy members_read_own), so for them the list is just themselves.
     */
    async listAssignees() {
      const me = await impl.getMember();
      if (!isStaffMember(me)) return [];
      let rows = [];
      try { rows = await impl.listMembers(); } catch { rows = []; }
      const staff = rows.filter(isStaffMember);
      if (!staff.some((m) => m.id === me.id)) staff.unshift(me);
      return staff.map((m) => ({ id: m.id, display_name: m.display_name, email: m.email }));
    },
    /** A staff-only note on a report (never shown to the reporter). Errors are plain Chinese sentences. */
    async addIssueNote(id, body) {
      try {
        if (!isStaffMember(await impl.getMember())) throw new Error('沒有權限：只有 Endex 員工可以寫內部筆記。');
        const text = String(body ?? '').trim();
        if (!text) throw new Error('請先寫筆記內容。');
        if (!(await impl.getIssue(id))) throw new Error('找不到這筆回報（可能已經被刪除）。');
        await impl.addIssueNote(id, text);
      } catch (e) { throw new Error(plainError(e, '筆記沒有加上，請稍後再試。')); }
    },

    // ---- 錄製紀錄 (rpc list_recordings; the database decides who sees which rows) ----
    /**
     * The recordings this person may see, as rpc('list_recordings') returns them. For anybody who is not staff
     * the Drive file id and folder are removed here, so no page can show them (opening files is a later step).
     * Errors are thrown as plain Chinese sentences.
     */
    async listRecordings() {
      try {
        const [rows, me] = await Promise.all([impl.listRecordings(), impl.getMember()]);
        const staff = isStaffMember(me);
        return (rows || []).map((r) => {
          if (staff) return r;
          const rest = { ...r };
          delete rest.drive_file_id;
          delete rest.drive_folder_path;
          return rest;
        });
      } catch (e) { throw new Error(plainError(e, '錄製紀錄沒有載入成功，請稍後再試。')); }
    },
    /**
     * Admin only on this site: remove one recordings row (the index entry; the file in Google Drive stays).
     * (The database decides: policies recordings_admin_delete / recordings_uploader_delete.)
     */
    async deleteRecording(id) {
      try {
        if (!canDeleteRecording(await impl.getMember())) throw new Error('沒有權限：只有管理員可以在這裡刪除錄製紀錄。');
        if (!(await impl.deleteRecording(id))) throw new Error('沒有刪到任何資料（沒有權限，或這筆紀錄已經不在了）。');
      } catch (e) { throw new Error(plainError(e, '刪除沒有成功，請稍後再試。')); }
    },

    // ---- 帳號管理 (admin only; the database enforces it, the page only hides it) ----
    listMembers: () => impl.listMembers(),
    listCustomerNames: () => impl.listCustomerNames(),
    /** Staff to-do: controller rows with an unknown product line (view controllers_missing_product_line). */
    listControllersMissingProductLine: () => impl.listControllersMissingProductLine(),
    /**
     * Apply one change to one member: { role?, status?, customer_scope?, can_write_vehicle? }.
     * Plans the UPDATE steps (admin-logic.js), runs them in order, resolves to the final row.
     * Throws Error(message in Chinese) when the rules refuse or the database says no.
     */
    async changeMember(id, want) {
      const me = await impl.getMember();
      if (!canOpenAdmin(me)) throw new Error('沒有權限：只有管理員可以管理帳號。');
      const target = (await impl.listMembers()).find((m) => m.id === id);
      const plan = planMemberChange(target, want, me.id);
      if (plan.error) throw new Error(plan.error);
      let row = target;
      for (let n = 0; n < plan.steps.length; n++) {
        try {
          const out = await impl.updateMember(id, plan.steps[n]);
          if (!out) throw new Error('沒有更新到任何資料（沒有權限，或這個帳號已不存在）。');
          row = out;
        } catch (e) {
          const msg = explainMemberError(e);
          throw new Error(n > 0 ? `前一步已經完成，但這一步失敗：${msg}（請重新整理確認目前狀態）` : msg);
        }
      }
      return row;
    },
    approveMember: (id, { role, customer_scope }) => api_.changeMember(id, { role, status: 'active', ...(role === 'customer' ? { customer_scope } : role === 'individual' ? { customer_scope: [] } : {}) }),
    rejectMember: (id) => api_.changeMember(id, { status: 'rejected' }),

    /**
     * The serial a vehicle is filed under, for a serial that is in no shipment: the one the controller itself
     * reports may differ from the label (units.device_sn). null when nobody registered it.
     */
    async labelOfDevice(serial) {
      const sn = normalizeSerial(serial);
      return sn ? (await impl.findUnit({ deviceSn: sn }))?.label_sn ?? null : null;
    },
    /**
     * Everything the history page needs, or null when the serial is not found.
     * componentId: the batch the person chose. When the serial is in several shipments and nothing says which one,
     * resolves to { choose: [lookup_serial rows], serial } instead.
     */
    async getVehicle(serial, { componentId = null } = {}) {
      const sn = normalizeSerial(serial);
      const rows = await impl.lookupSerial(sn);
      if (!rows.length) return null;
      const unit = await impl.findUnit({ labelSn: sn });
      const { row, candidates } = pickBatch(rows, { componentId, unit });
      if (!row) return { serial: sn, choose: candidates };
      // The recordings are an extra: when they cannot be read the rest of the page still shows.
      const ridesOf = impl.listRecordingsOf([...new Set([sn, unit?.device_sn].filter(Boolean))]).catch(() => null);
      const member = await impl.getMember();
      const isStaff = isStaffMember(member);
      const [batch, models, releases, knownIssues, modelIssues] = await Promise.all([
        impl.getBatch(row.shipment_id),
        impl.listModels(),
        impl.listReleasesForModel(row.vehicle_model),
        impl.lookupKnownIssues({ model: row.vehicle_model }),
        impl.listIssuesForModel(row.customer, row.vehicle_model),
      ]);
      const info = models.find((m) => m.customer === row.customer && m.vehicle_model === row.vehicle_model) || null;
      const ctrl = batch?.components.find((c) => c.id === row.component_id);
      const sig = ctrl?.sig ? await impl.lookupSig(ctrl.sig) : null;
      return buildVehicleView({
        serial: sn, row, batch, info, sig, releases, knownIssues, isStaff, candidates, unit, rides: await ridesOf,
        vehicleIssues: modelIssues.filter((i) => i.target_sn === sn),
        batchIssues: modelIssues.filter((i) => issueInBatch(i, row)),
      });
    },
  };
  return api_;
}
