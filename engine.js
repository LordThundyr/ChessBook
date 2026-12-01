// Small promise wrapper around worker.js.
import { toFen } from "./chess.js";

export class Engine {
  constructor() {
    this.w = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    this.id = 0; this.pend = new Map();
    this.w.onmessage = e => {
      const { id, res, err } = e.data, p = this.pend.get(id);
      this.pend.delete(id);
      if (p) err ? p.rej(new Error(err)) : p.res(res);
    };
  }
  call(msg) {
    return new Promise((res, rej) => { const id = ++this.id; this.pend.set(id, { res, rej }); this.w.postMessage({ ...msg, id }); });
  }
  async best(p, n, tl) {
    const r = await this.call({ op: "best", fen: toFen(p), n, tl });
    return r.map(x => ({ m: { f: x.f, t: x.t, p: x.p }, s: x.s }));
  }
  score(p, m) { return this.call({ op: "score", fen: toFen(p), move: m }); }
}
