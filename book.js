// Book logic: look a position up once (online first, local search as a last resort), store it, and a background builder
// that expands every stored move to MAX_PLIES.
import { TOPN, MAX_PLIES, TIME_MS, fromFen, toFen, keyOf, legal, apply, find, san, uci } from "./chess.js";
import * as DB from "./db.js";
import * as Online from "./online.js";
import { Engine } from "./engine.js";

export class Transient extends Error { }
export const uiEngine = new Engine(), builderEngine = new Engine();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const retried = new Set();

export async function ensure(p, eng, allowTemp = true) {
  const key = keyOf(p), have = await DB.getPos(key);
  // A position saved before a token was added (local search / cloud only) gets one more online look per session.
  const upgrade = !!have && have.complete && DB.isWeak(have) && Online.hasToken() && !Online.state.mastersBlocked && !retried.has(key);
  if (have && have.complete && !upgrade) return have;
  if (upgrade) retried.add(key);
  const fen = toFen(p);
  if (!legal(p).length) return have || { key, fen, opening: "", complete: true, moves: [] };

  const sug = await Online.suggest(p, TOPN);
  if (sug === null) {               // offline or rate limited
    if (!allowTemp) throw new Transient();
    const b = await eng.best(p, TOPN, TIME_MS);   // shown, but not saved, so it gets looked up properly later
    const moves = b.map((x, i) => ({ uci: uci(x.m), san: san(p, x.m), score: x.s, rank: i + 1, source: "offline", opening: "" }));
    return { key, fen, opening: "", complete: false, temp: true, moves: DB.mergeUser(moves, have) };
  }
  if (upgrade && !sug.moves.some(x => x.src === "masters")) return have;   // nothing better found; keep what is stored
  let src = sug.moves;
  if (!src.length) {                // unknown to both databases: fall back to the local search
    const b = await eng.best(p, TOPN, TIME_MS);
    src = b.map(x => ({ m: x.m, s: x.s, src: "engine", op: "" }));
  }
  return DB.storeComplete({
    key, fen, opening: sug.opening || "", complete: true,
    moves: src.map((x, i) => ({ uci: uci(x.m), san: san(p, x.m), score: x.s, rank: i + 1, source: x.src, opening: x.op || "" })),
  }, upgrade);
}

class Q {
  constructor() { this.a = []; this.h = 0; }
  push(x) { this.a.push(x); }
  shift() { const x = this.a[this.h++]; if (this.h > 1000 && this.h * 2 > this.a.length) { this.a = this.a.slice(this.h); this.h = 0; } return x; }
  get length() { return this.a.length - this.h; }
  clear() { this.a = []; this.h = 0; }
}

// breadth-first: the 3 best replies to every move, until MAX_PLIES; queued user moves go first
export const builder = {
  q: [new Q(), new Q()], seen: [new Set(), new Set()], done: 0,
  add(fen, ply, prio) { this.q[prio ? 0 : 1].push([fen, ply]); },
  clear() { this.q.forEach(x => x.clear()); this.seen.forEach(x => x.clear()); },
  get pending() { return this.q[0].length + this.q[1].length; },
  async start() {
    for (; ;) {
      const lvl = this.q[0].length ? 0 : this.q[1].length ? 1 : -1;
      if (lvl < 0) { await sleep(250); continue; }
      const [fen, ply] = this.q[lvl].shift();
      if (ply >= MAX_PLIES) continue;
      try {
        const p = fromFen(fen), rec = await ensure(p, builderEngine, false);
        this.done++;
        if (ply + 1 >= MAX_PLIES) continue;
        for (const r of rec.moves) {
          const m = find(p, r.uci); if (!m) continue;
          const ch = apply(p, m), k = keyOf(ch) + "|" + (ply + 1);
          if (!this.seen[lvl].has(k)) { this.seen[lvl].add(k); this.q[lvl].push([toFen(ch), ply + 1]); }
        }
      } catch (e) {
        if (e instanceof Transient) { this.add(fen, ply, lvl === 0); await sleep(Online.blocked() ? Math.min(Online.waitMs(), 60000) + 500 : 5000); }
        else await sleep(500);
      }
    }
  },
};
