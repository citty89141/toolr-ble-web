// Injected into the analyzer page of the integrated ToolR site by web/build_site.mjs.
// /analyzer/?rec=<id> opens recording <id> of the recorder (/rec/). Same origin, so its RAW_xxxx.CSV files are read
// straight from the recorder's IndexedDB (app/js/store.js: database "toolr-ble-2", stores "recs" and "csv"); nothing is copied or uploaded.
// 騎乘 only (2026-12-14, 2026-12-15): unless a member of the team (admin / endex / customer) is signed in, the analysis
// is 騎乘 only. No 騎乘 / 工程 switch, no button that leads to 工程, and an address with ?view=eng lands on 騎乘 too.
// That is an 個人使用者, a role nobody knows (the least), and nobody signed in at all: the rider site has no sign-in,
// so a rider there never sees 工程 (the full site requires sign-in anyway). Who is signed in is read from what the App
// keeps on this phone (same origin; the same check as web/home-roles.js readMember); a copy that cannot be read counts
// as nobody. This only decides what is shown: the files are the person's own recordings, already on this phone.
// Whose recording ?rec= may open: the same rule as the App's 紀錄 (app/js/auth-core.js recScopeOf, recorder.js
// recVisible), so an address typed by hand does not open what the App hides: 管理員 / Endex 員工 any but
// what an 個人使用者 recorded (recorder.js riderMade); 客戶 their own and
// those nobody owns (made before sign-in existed; the interim rule until a bike can be mapped to a customer's models);
// an 個人使用者 or a role nobody knows their own only. Nobody signed in (the rider site has no sign-in): any, as before.
(() => {
  let m = null;
  try {
    const s = JSON.parse(localStorage.getItem("toolr-auth-session")), c = JSON.parse(localStorage.getItem("toolr-auth-member"));
    const uid = s?.user?.id;
    if (uid && c?.member?.id && c.member.status === "active" && (c.uid ? c.uid === uid
      : !!c.member.email && String(c.member.email).trim().toLowerCase() === String(s.user.email || "").trim().toLowerCase())) m = c.member;
  } catch { /* nobody signed in */ }
  window.toolrRecOpenable = (r) => !m || (!!r && (r.owner === String(m.id) || (m.role === "customer" && !r.owner)
    || (["admin", "endex"].includes(m.role) && r.byRider !== true && (!r.cloud || !!r.cloud.customer))));
  if (m && ["admin", "endex", "customer"].includes(m.role)) return;   // the team: 騎乘 and 工程
  if (typeof window.setView !== "function") return;   // an analyzer older than the views: nothing to lock
  const css = document.createElement("style");
  css.textContent = "#viewRow, #backRide, #rideToEng, #rideDetail { display: none !important; }";
  document.head.append(css);
  const setView = window.setView;
  window.setView = (v, opt) => (v === "ride" ? setView(v, opt) : setView("ride"));
  window.toEng = () => {};
  setView("ride");
})();

(async () => {
  const id = Number(new URLSearchParams(location.search).get("rec"));
  if (!id) return;

  let db;
  try {
    db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("toolr-ble-2");
      // No recorder database in this browser: abort, or an empty one would be left behind and the recorder could never add its stores
      r.onupgradeneeded = () => r.transaction.abort();
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  } catch {
    return alert("這個瀏覽器裡沒有錄製資料（錄製頁和分析頁要在同一個瀏覽器）。");
  }
  const get = (store, key) => new Promise((resolve, reject) => {
    const q = db.transaction(store).objectStore(store).get(key);
    q.onsuccess = () => resolve(q.result);
    q.onerror = () => reject(q.error);
  });

  const rec = await get("recs", id);
  const openable = window.toolrRecOpenable;
  if (rec && typeof openable === "function" && !openable(rec)) {
    db.close();
    return alert(`找不到錄製 #${id}，或這個帳號不能開這一趟。`);
  }
  const files = [];
  // part < 0: the phone's GPS route (RAW_xxxx_GPS.CSV / .gpx). An analyzer with GPS support (tool_r claude/analyzer-gps:
  // it has attachGps) gets the CSV, which puts the route on the timeline; the .gpx is the same points. An older analyzer
  // would refuse to merge it with the RAW files, so it gets the RAW files only.
  const gps = typeof window.attachGps === "function";
  // 產線快檢: the check's report (RAW_xxxx_QC.json) goes along to an analyzer with the 產線 view (tool_r claude/analyzer-views:
  // window.QC_REPORTS), which then opens on it; an older analyzer gets the CSV only
  const qc = typeof window.QC_REPORTS === "object";
  // RAW_xxxx_INFO.txt goes along to an analyzer that reads it (tool_r 512b4a9: window.parseInfo): the controller's SIG and
  // version in it decide the temperature offset (− 36 / − 40). An older analyzer would take it for a log, so it doesn't get it
  const info = typeof window.parseInfo === "function";
  for (const f of rec?.csv || []) {
    const c = await get("csv", f.name);
    if (c && ((c.part ?? 0) >= 0 || (gps && /_GPS\.CSV$/i.test(c.name)))) files.push({ part: c.part ?? 0, file: new File([c.data], c.name, { type: "text/csv" }) });
    else if (c && info && /_INFO\.txt$/i.test(c.name)) files.push({ part: -1, file: new File([c.data], c.name, { type: "text/plain" }) });
    else if (c && qc && /_QC\.json$/i.test(c.name)) files.push({ part: -2, file: new File([c.data], c.name, { type: "application/json" }) });
  }
  // A long recording is several files with numbers of their own (RAW_0040.CSV, RAW_0041.CSV) and one INFO, named after the
  // first; the analyzer pairs them by name, so the other parts get a copy under theirs
  const inf = files.find((f) => /_INFO\.txt$/i.test(f.file.name));
  if (inf) for (const f of files.filter((f) => f.part >= 0)) {
    const name = f.file.name.replace(/\.CSV$/i, "_INFO.txt");
    if (!files.some((x) => x.file.name === name)) files.push({ part: -1, file: new File([inf.file], name, { type: "text/plain" }) });
  }
  db.close();
  if (!files.some((f) => f.part >= 0)) return alert(`找不到錄製 #${rec?.rec ?? id} 的 CSV，可能已經刪除。`);
  const list = files.sort((a, b) => a.part - b.part).map((f) => f.file);

  // Hand the files to the analyzer's own "開啟檔案" input, as if the user had picked them (several parts are merged by the analyzer)
  const input = document.getElementById("file");
  try {
    const dt = new DataTransfer();
    for (const f of list) dt.items.add(f);
    input.files = dt.files;
    input.dispatchEvent(new Event("change"));
  } catch {
    window.loadFiles(list);
  }
})();
