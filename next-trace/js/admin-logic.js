// Pure rules of the 帳號管理 page (no DOM, no network). Mirrors the database rules in
// supabase/migrations/20261204000200_access_helpers.sql (members_before_update) and
// 000600 (policies): only an active admin updates members; nobody changes their own
// role / status / customer_scope / can_write_vehicle; a role change resets
// can_write_vehicle to the role default unless the same UPDATE also changes the flag.
// 20261210000100: role 'individual' (個人使用者, a consumer with no customer) must have an EMPTY
// customer_scope (constraint members_individual_no_scope), so the planner always clears it.

export const ROLES = ['admin', 'endex', 'customer', 'individual'];

/** Only a customer has (and needs) a customer scope; an individual must have none. */
export const usesScope = (role) => role === 'customer';
export const STATUSES = ['pending', 'active', 'rejected', 'disabled'];
export const STATUS_TEXT = { pending: '等待核准', active: '使用中', rejected: '已拒絕', disabled: '已停用' };

/** Role default of can_write_vehicle (what the database sets when the role changes). */
export const defaultCanWrite = (role) => role === 'admin' || role === 'endex';

/** status -> statuses an admin may move it to from the page. */
export const STATUS_MOVES = {
  pending: ['active', 'rejected'],
  active: ['disabled'],
  disabled: ['active'],
  rejected: ['active'],
};

export const SELF_MESSAGE = '不能修改自己的角色、狀態、客戶範圍或寫入權限（資料庫不允許）。請另一位管理員來改。';

/** Clean a list of customer names: trim, drop empties, drop duplicates (names must match shipments.customer exactly otherwise). */
export function cleanScope(list) {
  const out = [];
  for (const x of list || []) {
    const t = String(x ?? '').trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Decide the UPDATE statements for one change.
 *   target: the members row as stored, want: { role?, status?, customer_scope?, can_write_vehicle? }
 *   actorId: id of the signed-in admin.
 * -> { error } | { steps: [patch, patch?], finalRole, finalCanWrite }
 * Step 1 never carries can_write_vehicle (so a role change gets the role default);
 * step 2 sets it only when the wanted value differs from what step 1 leaves behind.
 */
export function planMemberChange(target, want, actorId) {
  if (!target) return { error: '找不到這個帳號。' };
  if (actorId && target.id === actorId) return { error: SELF_MESSAGE };
  const role = want.role ?? target.role;
  const status = want.status ?? target.status;
  if (want.role !== undefined && !ROLES.includes(want.role)) return { error: `不認得的角色：${want.role}` };
  if (want.status !== undefined) {
    if (!STATUSES.includes(want.status)) return { error: `不認得的狀態：${want.status}` };
    if (want.status !== target.status && !(STATUS_MOVES[target.status] || []).includes(want.status)) {
      return { error: `帳號目前是「${STATUS_TEXT[target.status] || target.status}」，不能直接改成「${STATUS_TEXT[want.status]}」。` };
    }
  }
  // an individual never keeps a scope (the database refuses one), whatever the form still holds
  const scope = role === 'individual' ? [] : cleanScope(want.customer_scope ?? target.customer_scope);
  const first = {};
  if (role !== target.role) first.role = role;
  if (status !== target.status) first.status = status;
  if (!same(scope, cleanScope(target.customer_scope))) first.customer_scope = scope;
  // Only when this change touches role / status / scope (a flag-only change is not blocked).
  if (Object.keys(first).length && role === 'customer' && status === 'active' && scope.length === 0) {
    return { error: '客戶帳號至少要指定一個客戶名稱，否則什麼都看不到。' };
  }

  const afterFirst = role !== target.role ? defaultCanWrite(role) : !!target.can_write_vehicle;
  const wantFlag = want.can_write_vehicle === undefined ? afterFirst : !!want.can_write_vehicle;
  const steps = [];
  if (Object.keys(first).length) steps.push(first);
  if (wantFlag !== afterFirst) steps.push({ can_write_vehicle: wantFlag });
  return { steps, finalRole: role, finalCanWrite: wantFlag };
}

/** What the "approve" form sends: a role and (customers) scope chosen from the list + free text. */
export function buildApproval({ role, picked = [], extra = '' }) {
  const names = cleanScope([...picked, ...String(extra || '').split(/[,，、\n]/)]);
  const want = { role, status: 'active' };
  if (role === 'customer') want.customer_scope = names;
  if (role === 'individual') want.customer_scope = [];
  return want;
}

/** Turn a database / API error into a sentence for the person. */
export function explainMemberError(err) {
  const msg = String(err?.message ?? err ?? '');
  const code = err?.code;
  if (/cannot change your own/i.test(msg)) return SELF_MESSAGE;
  if (/only an admin/i.test(msg)) return '只有管理員可以改這些欄位。';
  if (/members_individual_no_scope/i.test(msg)) return '個人使用者不能指定客戶（客戶範圍必須是空的）。';
  if (code === '42501' || /row-level security|permission denied/i.test(msg)) return '沒有權限做這個修改（資料庫拒絕）。';
  return msg || '修改失敗。';
}

/** pending first (oldest first), everything else sorted by e-mail. */
export function splitMembers(list) {
  const pending = list.filter((m) => m.status === 'pending')
    .sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
  const others = list.filter((m) => m.status !== 'pending')
    .sort((a, b) => String(a.email ?? '').localeCompare(String(b.email ?? '')));
  return { pending, others };
}
