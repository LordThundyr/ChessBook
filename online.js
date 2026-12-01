// Looks positions up in public chess databases (Lichess):
//   1. masters opening explorer  (needs a free Lichess API token)
//   2. cloud evaluation          (no token)
// suggest() returns null on a temporary failure (offline / rate limited), { moves: [], opening } otherwise.
import { toFen, legal, uci, isUp } from "./chess.js";

export const state = { lastError: "", mastersBlocked: false };
let blockedUntil = 0, last = 0, chain = Promise.resolve();
const sleep = ms => new Promise(r => setTimeout(r, ms));

const getToken = () => { try { return localStorage.getItem("lichess_token") || ""; } catch { return ""; } };
export const hasToken = () => !!getToken();
export function setToken(t) { try { localStorage.setItem("lichess_token", t.trim()); } catch { } state.mastersBlocked = false; }
export const blocked = () => Date.now() < blockedUntil;
export const waitMs = () => Math.max(0, blockedUntil - Date.now());

// one request at a time, 300 ms apart; HTTP 429 pauses all lookups for 60 s, as Lichess asks
function get(url, auth) {
  const job = chain.then(async () => {
    if (blocked()) return { transient: true };
    const gap = 300 - (Date.now() - last); if (gap > 0) await sleep(gap);
    const ctrl = new AbortController(), to = setTimeout(() => ctrl.abort(), 15000);
    try {
      const headers = auth && getToken() ? { Authorization: "Bearer " + getToken() } : {};
      const r = await fetch(url, { headers, signal: ctrl.signal });
      last = Date.now();
      if (r.status === 429) { blockedUntil = Date.now() + 60000; state.lastError = "Rate limited by Lichess (429), pausing 60 s"; return { transient: true }; }
      if (r.status >= 500) { state.lastError = "Lichess server error " + r.status; return { transient: true }; }
      if (r.status === 401 || r.status === 403) { state.lastError = "Lichess rejected the token (" + r.status + ")"; return { data: null }; }
      if (!r.ok) return { data: null };
      state.lastError = "";
      return { data: await r.json() };
    } catch (e) {
      last = Date.now(); state.lastError = "Network or browser (CORS) error: " + (e.message || e);
      return { transient: true, netError: true };
    } finally { clearTimeout(to); }
  });
  chain = job.catch(() => { });
  return job;
}

// Lichess writes castling as king-takes-rook (e1h1); convert to king-moves-two-squares
function resolve(p, u) {
  if (!u || u.length < 4) return null;
  const f = u.charCodeAt(0) - 97 + (8 - +u[1]) * 8; let t = u.charCodeAt(2) - 97 + (8 - +u[3]) * 8;
  const pr = u[4] || "", pc = p.b[f];
  if ((pc === "K" || pc === "k") && p.b[t] !== "." && isUp(p.b[t]) === isUp(pc)) t = t > f ? f + 2 : f - 2;
  return legal(p).find(m => m.f === f && m.t === t && m.p === pr) || null;
}
const opName = o => (o && o.name ? (o.eco ? o.eco + " " : "") + o.name : "");
function toCp(win, draw, loss) {
  const n = win + draw + loss; if (!n) return 0;
  const s = Math.min(0.99, Math.max(0.01, (win + draw / 2) / n));
  return Math.round(400 * Math.log10(s / (1 - s)));
}

export async function suggest(p, n) {
  const fen = encodeURIComponent(toFen(p));
  let opening = "", mastersNetError = false;
  if (hasToken() && !state.mastersBlocked) {
    const r = await get(`https://explorer.lichess.ovh/masters?fen=${fen}&moves=${n}`, true);
    if (r.transient && !r.netError) return null;                    // rate limit / server trouble
    if (r.netError) mastersNetError = true;                         // offline, or the browser blocked the request
    else if (r.data) {
      opening = opName(r.data.opening);
      const moves = [];
      for (const e of r.data.moves || []) {
        const m = resolve(p, e.uci); if (!m) continue;
        moves.push({ m, s: p.w ? toCp(e.white, e.draws, e.black) : toCp(e.black, e.draws, e.white), src: "masters", op: opName(e.opening) });
      }
      if (moves.length) return { moves: moves.slice(0, n), opening };
    }
  }
  const c = await get(`https://lichess.org/api/cloud-eval?fen=${fen}&multiPv=${n}`, false);
  if (c.transient) return null;
  if (mastersNetError) {      // cloud eval worked, so we are online: the masters call itself is being blocked
    state.mastersBlocked = true;
    state.lastError = "Browser blocked the masters explorer request (CORS); using cloud evaluation instead";
  }
  const moves = [];
  for (const pv of c.data?.pvs || []) {
    const m = resolve(p, (pv.moves || "").split(" ")[0]); if (!m) continue;
    const cp = pv.cp !== undefined ? pv.cp : (pv.mate > 0 ? 30000 : -30000);
    moves.push({ m, s: p.w ? cp : -cp, src: "cloud", op: "" });    // Lichess scores are from White's point of view
  }
  return { moves: moves.slice(0, n), opening };
}
