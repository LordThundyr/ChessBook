// Chess rules + small iterative-deepening search (port of Chess.cs). Used by the page and by the worker.
export const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const TOPN = 3;          // moves stored per position
export const MAX_PLIES = 10;    // total moves (both players) from move 1 of a variation
export const TIME_MS = 80;      // local search time per position
const MAX_DEPTH = 5, INF = 1000000;
const FILES = "abcdefgh";
const KN = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
const KG = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
const BD = [[-1,-1],[-1,1],[1,-1],[1,1]];
const RD = [[-1,0],[1,0],[0,-1],[0,1]];
const CR = [[60,"K"],[63,"K"],[56,"Q"],[60,"Q"],[4,"k"],[7,"k"],[0,"q"],[4,"q"]];
const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

export const isUp = ch => ch !== ch.toLowerCase();
const inb = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
export const sqName = s => FILES[s & 7] + (8 - (s >> 3));
export const uci = m => sqName(m.f) + sqName(m.t) + (m.p || "");

// ---- position: { b: 64 chars (a8 first), w: white to move, c: castling string, ep: square or -1 }
export function fromFen(fen) {
  const f = fen.split(" "), b = [];
  for (const ch of f[0]) {
    if (ch === "/") continue;
    if (ch >= "1" && ch <= "8") for (let i = 0; i < +ch; i++) b.push("."); else b.push(ch);
  }
  const ep = f[3] === "-" ? -1 : (8 - +f[3][1]) * 8 + FILES.indexOf(f[3][0]);
  return { b, w: f[1] === "w", c: f[2] === "-" ? "" : f[2], ep };
}
export function toFen(p) {
  let s = "";
  for (let r = 0; r < 8; r++) {
    let n = 0;
    for (let c = 0; c < 8; c++) { const ch = p.b[r * 8 + c]; if (ch === ".") n++; else { if (n) s += n; n = 0; s += ch; } }
    if (n) s += n;
    if (r < 7) s += "/";
  }
  return `${s} ${p.w ? "w" : "b"} ${p.c || "-"} ${p.ep < 0 ? "-" : sqName(p.ep)} 0 1`;
}
export const keyOf = p => toFen(p).split(" ").slice(0, 4).join(" ");

export function attacked(b, sq, byw) {
  const r = sq >> 3, c = sq & 7;
  const P = byw ? "P" : "p", N = byw ? "N" : "n", K = byw ? "K" : "k", B = byw ? "B" : "b", R = byw ? "R" : "r", Q = byw ? "Q" : "q";
  const pr = byw ? r + 1 : r - 1;
  for (const dc of [-1, 1]) if (inb(pr, c + dc) && b[pr * 8 + c + dc] === P) return true;
  for (const [dr, dc] of KN) if (inb(r + dr, c + dc) && b[(r + dr) * 8 + c + dc] === N) return true;
  for (const [dr, dc] of KG) if (inb(r + dr, c + dc) && b[(r + dr) * 8 + c + dc] === K) return true;
  for (let pass = 0; pass < 2; pass++)
    for (const [dr, dc] of pass ? RD : BD) {
      let rr = r + dr, cc = c + dc;
      while (inb(rr, cc)) {
        const x = b[rr * 8 + cc];
        if (x !== ".") { if (x === Q || x === (pass ? R : B)) return true; break; }
        rr += dr; cc += dc;
      }
    }
  return false;
}

export function pseudo(p) {
  const b = p.b, w = p.w, out = [];
  for (let sq = 0; sq < 64; sq++) {
    const pc = b[sq];
    if (pc === "." || isUp(pc) !== w) continue;
    const r = sq >> 3, c = sq & 7, u = pc.toUpperCase();
    if (u === "P") {
      const d = w ? -1 : 1, r1 = r + d, last = w ? 0 : 7;
      if (r1 < 0 || r1 > 7) continue;
      const promos = r1 === last ? ["q", "r", "b", "n"] : [""];
      let t = r1 * 8 + c;
      if (b[t] === ".") {
        for (const x of promos) out.push({ f: sq, t, p: x });
        if (r === (w ? 6 : 1) && b[t + d * 8] === ".") out.push({ f: sq, t: t + d * 8, p: "" });
      }
      for (const dc of [-1, 1]) if (inb(r1, c + dc)) {
        t = r1 * 8 + c + dc;
        if ((b[t] !== "." && isUp(b[t]) !== w) || t === p.ep) for (const x of promos) out.push({ f: sq, t, p: x });
      }
    } else if (u === "N" || u === "K") {
      for (const [dr, dc] of u === "N" ? KN : KG) if (inb(r + dr, c + dc)) {
        const t = (r + dr) * 8 + c + dc;
        if (b[t] === "." || isUp(b[t]) !== w) out.push({ f: sq, t, p: "" });
      }
    } else {
      const dirs = u === "B" ? BD : u === "R" ? RD : BD.concat(RD);
      for (const [dr, dc] of dirs) {
        let rr = r + dr, cc = c + dc;
        while (inb(rr, cc)) {
          const t = rr * 8 + cc;
          if (b[t] === ".") out.push({ f: sq, t, p: "" });
          else { if (isUp(b[t]) !== w) out.push({ f: sq, t, p: "" }); break; }
          rr += dr; cc += dc;
        }
      }
    }
  }
  const bs = w ? 56 : 0, k = bs + 4, Kc = w ? "K" : "k", Rc = w ? "R" : "r";
  const ks = p.c.includes(w ? "K" : "k"), qs = p.c.includes(w ? "Q" : "q");
  if (b[k] === Kc && (ks || qs) && !attacked(b, k, !w)) {
    if (ks && b[bs + 5] === "." && b[bs + 6] === "." && b[bs + 7] === Rc && !attacked(b, bs + 5, !w)) out.push({ f: k, t: bs + 6, p: "" });
    if (qs && b[bs + 1] === "." && b[bs + 2] === "." && b[bs + 3] === "." && b[bs] === Rc && !attacked(b, bs + 3, !w)) out.push({ f: k, t: bs + 2, p: "" });
  }
  return out;
}

export function apply(p, m) {
  const b = p.b.slice(), pc = b[m.f], w = isUp(pc), cap = b[m.t];
  let ep = -1;
  b[m.t] = pc; b[m.f] = ".";
  if (pc === "P" || pc === "p") {
    if (m.t === p.ep && cap === "." && (m.f & 7) !== (m.t & 7)) b[m.t + (w ? 8 : -8)] = ".";
    if (Math.abs(m.t - m.f) === 16)
      for (const dc of [-1, 1]) { const cc = (m.t & 7) + dc; if (cc >= 0 && cc < 8 && b[(m.t >> 3) * 8 + cc] === (w ? "p" : "P")) ep = (m.f + m.t) >> 1; }
    if (m.p) b[m.t] = w ? m.p.toUpperCase() : m.p;
  }
  if ((pc === "K" || pc === "k") && Math.abs(m.t - m.f) === 2) {
    const rk = w ? "R" : "r";
    if (m.t > m.f) { b[m.f + 3] = "."; b[m.f + 1] = rk; } else { b[m.f - 4] = "."; b[m.f - 1] = rk; }
  }
  let c = p.c;
  for (const [s, ch] of CR) if (m.f === s || m.t === s) c = c.replace(ch, "");
  return { b, w: !w, c, ep };
}

export const inCheck = p => attacked(p.b, p.b.indexOf(p.w ? "K" : "k"), !p.w);

export function legal(p) {
  const K = p.w ? "K" : "k", out = [];
  for (const m of pseudo(p)) { const n = apply(p, m); if (!attacked(n.b, n.b.indexOf(K), !p.w)) out.push(m); }
  return out;
}
export const find = (p, u) => legal(p).find(m => uci(m) === u) || null;

export function san(p, m) {
  const pc = p.b[m.f], u = pc.toUpperCase();
  const cap = p.b[m.t] !== "." || (u === "P" && m.t === p.ep && (m.f & 7) !== (m.t & 7));
  let s;
  if (u === "K" && Math.abs(m.t - m.f) === 2) s = m.t > m.f ? "O-O" : "O-O-O";
  else {
    s = "";
    if (u === "P") { if (cap) s += FILES[m.f & 7]; }
    else {
      s += u;
      const oth = legal(p).filter(o => o.t === m.t && o.f !== m.f && p.b[o.f] === pc);
      if (oth.length) {
        if (oth.every(o => (o.f & 7) !== (m.f & 7))) s += FILES[m.f & 7];
        else if (oth.every(o => (o.f >> 3) !== (m.f >> 3))) s += String(8 - (m.f >> 3));
        else s += sqName(m.f);
      }
    }
    s += (cap ? "x" : "") + sqName(m.t) + (m.p ? "=" + m.p.toUpperCase() : "");
  }
  const n = apply(p, m);
  if (inCheck(n)) s += legal(n).length ? "+" : "#";
  return s;
}

// ---- evaluation and iterative-deepening search
export function evaluate(p) {
  let s = 0;
  for (let sq = 0; sq < 64; sq++) {
    const pc = p.b[sq]; if (pc === ".") continue;
    const u = pc.toLowerCase(), w = isUp(pc), r = sq >> 3, c = sq & 7, adv = w ? 7 - r : r;
    let v = VAL[u]; const cd = Math.min(c, 7 - c) + Math.min(r, 7 - r);
    if (u === "n") v += cd * 8 - (adv === 0 ? 12 : 0);
    else if (u === "b") v += cd * 4 - (adv === 0 ? 12 : 0);
    else if (u === "p") v += (adv - 1) * (c === 3 || c === 4 ? 20 : c === 2 || c === 5 ? 8 : 2);
    else if (u === "k") v += adv === 0 ? (c === 1 || c === 2 || c === 6 ? 25 : 0) : -30;
    s += w ? v : -v;
  }
  return p.w ? s : -s;
}
const val = ch => (ch === "." ? 0 : VAL[ch.toLowerCase()]);
const order = (p, m) => val(p.b[m.t]) * 10 - val(p.b[m.f]) / 10 + (m.p ? 5000 : 0);
const TIMEOUT = { timeout: true };

function makeEngine() {
  const t0 = performance.now(); let dl = -1, n = 0;
  const tick = () => { if (dl >= 0 && (++n & 255) === 0 && performance.now() - t0 > dl) throw TIMEOUT; };
  function q(p, a, b, d) {
    tick();
    const st = evaluate(p); if (st >= b || d === 0) return st;
    a = Math.max(a, st);
    const K = p.w ? "K" : "k";
    const caps = pseudo(p).filter(m => p.b[m.t] !== "." || m.p).sort((x, y) => order(p, y) - order(p, x));
    for (const m of caps) {
      const c = apply(p, m);
      if (attacked(c.b, c.b.indexOf(K), !p.w)) continue;
      a = Math.max(a, -q(c, -b, -a, d - 1));
      if (a >= b) break;
    }
    return a;
  }
  function nm(p, d, a, b, ply) {
    tick();
    if (d === 0) return q(p, a, b, 3);
    const ms = legal(p);
    if (!ms.length) return inCheck(p) ? -30000 + ply : 0;
    ms.sort((x, y) => order(p, y) - order(p, x));
    let best = -INF;
    for (const m of ms) {
      best = Math.max(best, -nm(apply(p, m), d - 1, -b, -a, ply + 1));
      a = Math.max(a, best);
      if (a >= b) break;
    }
    return best;
  }
  return { nm, setDeadline: ms => { dl = ms; } };
}

// n best moves (best first), scores in centipawns for the side to move
export function best(p, n = TOPN, tlMs = TIME_MS) {
  let ms = legal(p).sort((x, y) => order(p, y) - order(p, x));
  if (!ms.length) return [];
  const e = makeEngine(); let res = null;
  for (let d = 1; d <= MAX_DEPTH; d++) {
    e.setDeadline(d === 1 ? -1 : tlMs);
    try {
      const cur = [];
      for (const m of ms) {
        const top = cur.map(x => x.s).sort((x, y) => y - x);
        const al = top.length >= n ? top[n - 1] : -INF;
        cur.push({ m, s: -e.nm(apply(p, m), d - 1, -INF, -al, 1) });
      }
      cur.sort((x, y) => y.s - x.s);
      res = cur; ms = cur.map(x => x.m);
      if (cur[0].s > 29000) break;
    } catch (ex) { if (ex === TIMEOUT) break; throw ex; }
  }
  return res.slice(0, n);
}
export const scoreMove = (p, m) => -makeEngine().nm(apply(p, m), 2, -INF, INF, 1);
