// Persistenz: IndexedDB (bevorzugt), sonst localStorage, sonst Arbeitsspeicher.
// Stores: kv (Schlüssel/Wert), preds (Prognose-Log), bets (Tracker).
export const KV_KEYS = ["factors", "factorInputs", "fitText", "fitSettings", "esTxt", "esSettings", "learned", "results"];
const DB = "analysetool", VER = 1, STORES = ["kv", "preds", "bets"];
function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

function idbBackend(db) {
  const tx = (s, mode = "readonly") => db.transaction(s, mode).objectStore(s);
  return {
    kind: "indexeddb",
    kvGet: (k) => req(tx("kv").get(k)),
    kvSet: (k, v) => req(tx("kv", "readwrite").put(v, k)),
    kvDel: (k) => req(tx("kv", "readwrite").delete(k)),
    all: (s) => req(tx(s).getAll()),
    put: (s, o) => req(tx(s, "readwrite").put(o)),
    del: (s, id) => req(tx(s, "readwrite").delete(id)),
    clear: (s) => req(tx(s, "readwrite").clear()),
  };
}
function lsBackend(storage, kind) {
  const P = "analysetool:"; const rd = (k, d) => { try { const v = storage.getItem(P + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }; const wr = (k, v) => storage.setItem(P + k, JSON.stringify(v));
  return {
    kind,
    kvGet: async (k) => rd("kv:" + k, undefined), kvSet: async (k, v) => wr("kv:" + k, v), kvDel: async (k) => storage.removeItem(P + "kv:" + k),
    all: async (s) => rd("tbl:" + s, []),
    put: async (s, o) => { const a = rd("tbl:" + s, []); if (o.id === undefined) { o.id = (a.reduce((m, x) => Math.max(m, x.id), 0) || 0) + 1; a.push(o); } else { const i = a.findIndex((x) => x.id === o.id); if (i >= 0) a[i] = o; else a.push(o); } wr("tbl:" + s, a); return o.id; },
    del: async (s, id) => wr("tbl:" + s, rd("tbl:" + s, []).filter((x) => x.id !== id)),
    clear: async (s) => wr("tbl:" + s, []),
  };
}
function memBackend() { const kv = new Map(), t = { preds: [], bets: [] }; let n = 1; return {
  kind: "memory", kvGet: async (k) => kv.get(k), kvSet: async (k, v) => { kv.set(k, v); }, kvDel: async (k) => { kv.delete(k); },
  all: async (s) => t[s].slice(), put: async (s, o) => { if (o.id === undefined) { o.id = n++; t[s].push(o); } else { const i = t[s].findIndex((x) => x.id === o.id); if (i >= 0) t[s][i] = o; else t[s].push(o); } return o.id; },
  del: async (s, id) => { t[s] = t[s].filter((x) => x.id !== id); }, clear: async (s) => { t[s] = []; } }; }

export async function openStore(opts = {}) {
  let be = null;
  if (!opts.forceFallback && typeof indexedDB !== "undefined") {
    try {
      const db = await new Promise((res, rej) => { const r = indexedDB.open(DB, VER); r.onupgradeneeded = () => { const d = r.result; d.createObjectStore("kv"); d.createObjectStore("preds", { keyPath: "id", autoIncrement: true }); d.createObjectStore("bets", { keyPath: "id", autoIncrement: true }); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error("blocked")); setTimeout(() => rej(new Error("timeout")), 4000); });
      be = idbBackend(db); await be.kvSet("_probe", 1);
    } catch (e) { be = null; }
  }
  if (!be) { try { const s = window.localStorage; s.setItem("analysetool:_p", "1"); s.removeItem("analysetool:_p"); be = lsBackend(s, "localstorage"); } catch (e) { be = memBackend(); } }
  const api = {
    backend: be.kind,
    get: (k, d) => be.kvGet(k).then((v) => (v === undefined ? d : v)), set: (k, v) => be.kvSet(k, v), del: (k) => be.kvDel(k),
    preds: { all: () => be.all("preds"), put: (o) => be.put("preds", o), del: (id) => be.del("preds", id), clear: () => be.clear("preds") },
    bets: { all: () => be.all("bets"), put: (o) => be.put("bets", o), del: (id) => be.del("bets", id), clear: () => be.clear("bets") },
    async exportAll() { return { app: "analysetool", schema: 1, exportedAt: new Date().toISOString(), preds: await be.all("preds"), bets: await be.all("bets"), settings: await api.get("settings", {}), oddsOverrides: await api.get("oddsOverrides", {}), kv: Object.fromEntries(await Promise.all(KV_KEYS.map(async (k) => [k, await api.get(k, null)]))) }; },
    async importAll(o) { if (!o || o.app !== "analysetool") throw new Error("Keine Analysetool-Sicherung"); await be.clear("preds"); await be.clear("bets"); for (const p of o.preds || []) await be.put("preds", p); for (const b of o.bets || []) await be.put("bets", b); await be.kvDel("syncStamp"); if (o.settings) await be.kvSet("settings", o.settings); if (o.oddsOverrides) await be.kvSet("oddsOverrides", o.oddsOverrides); for (const k of KV_KEYS) { const v = o.kv && o.kv[k]; if (v !== undefined && v !== null) await be.kvSet(k, v); else await be.kvDel(k); } },
    async clearAll() { await be.clear("preds"); await be.clear("bets"); for (const k of ["live", "snapshotImport", "settings", "oddsOverrides", "liveStatus", "syncStamp", ...KV_KEYS]) await be.kvDel(k); },
  };
  try { if (navigator.storage && navigator.storage.persist) api.persisted = await navigator.storage.persist(); } catch (e) { /* optional */ }
  return api;
}
