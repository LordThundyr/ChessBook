// Opening book storage in IndexedDB (the browser's built-in database; lives on the phone).
// One record per position: { key, fen, opening, complete, moves: [{uci, san, score, rank, source, opening}] }
import { TOPN } from "./chess.js";

const NAME = "chess_openings", STORE = "positions";
let dbp;
function open() {
  return (dbp ||= new Promise((res, rej) => {
    const rq = indexedDB.open(NAME, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE, { keyPath: "key" });
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  }));
}
const wrap = rq => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
async function run(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode), s = t.objectStore(STORE); let out;
    fn(s, v => { out = v; });
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}

export const getPos = async key => (await open(), run("readonly", (s, ret) => { const g = s.get(key); g.onsuccess = () => ret(g.result); }));
export const count = () => run("readonly", (s, ret) => { const c = s.count(); c.onsuccess = () => ret(c.result); });
export const exportAll = () => run("readonly", (s, ret) => { const g = s.getAll(); g.onsuccess = () => ret(g.result); });

// moves the user added by hand survive when the engine/online results for the position arrive later
export function mergeUser(fresh, have) {
  const users = (have?.moves || []).filter(m => m.source === "user" && !fresh.some(f => f.uci === m.uci));
  return fresh.concat(users);
}

// "Weak" = every move came from the local search or cloud evaluation, so there are no master games or opening names yet.
export const isWeak = r => !!r && r.moves.some(m => m.source !== "user") && r.moves.every(m => m.source === "engine" || m.source === "cloud" || m.source === "user");

// Saves a complete record unless one is already stored; returns what is stored.
// With replaceWeak, a weak stored record is replaced by a better one (for example once a Lichess token has been added).
export function storeComplete(rec, replaceWeak = false) {
  return run("readwrite", (s, ret) => {
    const g = s.get(rec.key);
    g.onsuccess = () => {
      if (g.result && g.result.complete && !(replaceWeak && isWeak(g.result))) return ret(g.result);
      rec.moves = mergeUser(rec.moves, g.result);
      s.put(rec); ret(rec);
    };
  });
}

// A move the user made that was not in the book.
export function addUserMove(key, fen, mv) {
  return run("readwrite", (s) => {
    const g = s.get(key);
    g.onsuccess = () => {
      const rec = g.result || { key, fen, opening: "", complete: false, moves: [] };
      if (!rec.moves.some(x => x.uci === mv.uci)) {
        const mx = rec.moves.reduce((a, x) => Math.max(a, x.rank), TOPN);
        rec.moves.push({ ...mv, rank: mx + 1, source: "user", opening: "" });
        s.put(rec);
      }
    };
  });
}

export async function importAll(records) {
  let n = 0;
  for (const r of records) {
    if (!r || !r.key || !Array.isArray(r.moves)) continue;
    await run("readwrite", s => {
      const g = s.get(r.key);
      g.onsuccess = () => {
        if (!g.result) s.put(r);
        else {
          const have = g.result;
          for (const m of r.moves) if (!have.moves.some(x => x.uci === m.uci)) have.moves.push(m);
          if (!have.complete && r.complete) have.complete = true;
          if (!have.opening && r.opening) have.opening = r.opening;
          s.put(have);
        }
      };
    });
    n++;
  }
  return n;
}
