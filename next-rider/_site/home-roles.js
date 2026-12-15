// The site's home page after sign-in (web/portal/index.html): which cards one person sees. Plain script (the home page
// is one static file) that also loads in Node for app/test/home-roles.test.mjs.
//
// The home page does not sign anyone in and asks no server: it reads what the App keeps on this phone after sign-in
// (app/js/auth-core.js: CACHE_KEY, the members row; SESSION_KEY, the Supabase session; same origin, so the same
// localStorage). That decides only what is SHOWN here. What a person may actually do is decided where it is done:
// the App checks the server again, and the database's rules decide what the 車輛履歷 site returns.
//
//   staff (管理員, Endex 員工)   every ToolR card, and 車輛履歷 (帳號管理 for 管理員 only)
//   customer (客戶)              產線快檢 and 校正與檢測 too (decided 2026-12-15), no eBike Tool; 車輛履歷: 查車, 問題回報
//   individual (個人使用者)      what the rider App has: 儀表板, 紀錄, 設定 (感受), 更新, and 回報問題 (a sheet in
//                                the App, app/js/report.js). Nothing of 車輛履歷, and
//                                nothing that says it exists (2026-12-12)
//   a role this page does not know   like an individual (least)
//   nobody signed in / pending / rejected / disabled / cache older than the App's offline limit: the sign-in card only
(function (root) {
  const CACHE_KEY = "toolr-auth-member";
  const SESSION_KEY = "toolr-auth-session";
  const OFFLINE_GRACE_MS = 14 * 24 * 60 * 60 * 1000;   // app/js/auth-core.js

  const APP = ["dash", "logs", "tune"];
  const CARDS = {
    staff: [...APP, "burn", "qc", "svc", "analyzer", "ota", "param", "trace-find", "trace-report"],
    customer: [...APP, "burn", "qc", "svc", "analyzer", "ota", "trace-find", "trace-report"],
    individual: [...APP, "fw", "report"],
  };
  const ROLE_LABEL = { admin: "管理員", endex: "Endex 員工", customer: "客戶", individual: "個人使用者" };

  /** The App's copy of the signed-in member, or null (nobody, not active, or too old to open the App offline). */
  // The copy of the members row must be the session's account's (app/js/auth-core.js cacheBelongs): the session is
  // shared with other tabs and the 車輛履歷 site, which may sign in someone else. uid: the session's user id the App
  // asked with; a copy without it (older App) counts only if the e-mail addresses agree.
  function readMember(storage, now) {
    try {
      const s = JSON.parse(storage.getItem(SESSION_KEY));
      if (!s || typeof s.refresh_token !== "string" || !s.refresh_token) return null;
      const uid = s.user?.id;
      if (typeof uid !== "string" || !uid) return null;
      const c = JSON.parse(storage.getItem(CACHE_KEY));
      const m = c?.member;
      if (!m || !m.id || m.status !== "active" || !Number.isFinite(c.checkedAt)) return null;
      if (c.uid ? c.uid !== uid : !(typeof m.email === "string" && m.email.trim()
        && m.email.trim().toLowerCase() === String(s.user.email || "").trim().toLowerCase())) return null;
      if (now - c.checkedAt > OFFLINE_GRACE_MS) return null;
      return { id: String(m.id), role: String(m.role || ""), name: String(m.display_name || m.email || "").trim() };
    } catch { return null; }
  }

  /** → { set: "staff" | "customer" | "individual", cards: [data-card…], roleLabel } for an active member. */
  function homeFor(member) {
    const role = member?.role;
    const set = role === "admin" || role === "endex" ? "staff" : role === "customer" ? "customer" : "individual";
    // 回報問題 is for a real 個人使用者: a role nobody knows may not send one (app/js/report.js canReport)
    const cards = CARDS[set].filter((c) => c !== "report" || role === "individual");
    if (role === "admin") cards.push("trace-admin");
    return { set, cards, roleLabel: ROLE_LABEL[role] || "使用者" };
  }

  /** Signed out on this phone (what the App's own 登出 does first; the App tells the server when it next opens). */
  function signOutHere(storage) {
    for (const k of [SESSION_KEY, CACHE_KEY]) { try { storage.removeItem(k); } catch { /* gone */ } }
  }

  const api = { CACHE_KEY, SESSION_KEY, OFFLINE_GRACE_MS, CARDS, readMember, homeFor, signOutHere };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.homeRoles = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
