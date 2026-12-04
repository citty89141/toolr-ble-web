// The one data layer used by every page. Two implementations hide behind it:
//   demo     -> api-demo.js      (fake data, default while config.js is empty)
//   supabase -> api-supabase.js  (real database, untested)
// Functions here are the same in both modes.
import { isDemoMode, buildVehicleView, issueInBatch, normalizeSerial } from './logic.js';
import { createDemoImpl } from './api-demo.js';

/** opts: { config, search, storage, loc, history } */
export async function createApi(opts) {
  const demo = isDemoMode(opts.config, opts.search);
  let impl;
  if (demo) impl = createDemoImpl(opts.storage);
  else {
    const { createSupabaseImpl } = await import('./api-supabase.js'); // CDN import happens only here
    impl = await createSupabaseImpl(opts);
  }

  return {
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
    /** onlyMine: only the signed-in person's own reports (home page). */
    listMyIssues: (args) => impl.listIssues(args),

    /** Everything the history page needs, or null when the serial is not found. */
    async getVehicle(serial) {
      const sn = normalizeSerial(serial);
      const rows = await impl.lookupSerial(sn);
      const row = rows[0];
      if (!row) return null;
      const member = await impl.getMember();
      const isStaff = !!member && member.status === 'active' && (member.role === 'admin' || member.role === 'endex');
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
        serial: sn, row, batch, info, sig, releases, knownIssues, isStaff,
        vehicleIssues: modelIssues.filter((i) => i.target_sn === sn),
        batchIssues: modelIssues.filter((i) => issueInBatch(i, row)),
      });
    },
  };
}
