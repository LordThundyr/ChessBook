// Runs the local search off the main thread so the board stays responsive.
import { fromFen, best, scoreMove } from "./chess.js";

self.onmessage = e => {
  const { id, op, fen, n, tl, move } = e.data;
  try {
    const p = fromFen(fen);
    if (op === "best") self.postMessage({ id, res: best(p, n, tl).map(x => ({ f: x.m.f, t: x.m.t, p: x.m.p, s: x.s })) });
    else if (op === "score") self.postMessage({ id, res: scoreMove(p, move) });
  } catch (err) { self.postMessage({ id, err: String(err && err.message || err) }); }
};
