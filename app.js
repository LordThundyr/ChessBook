import { START, MAX_PLIES, fromFen, toFen, keyOf, legal, apply, find, san, uci, inCheck } from "./chess.js";
import * as DB from "./db.js";
import * as Online from "./online.js";
import { ensure, builder, uiEngine } from "./book.js";

const $ = id => document.getElementById(id);
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };

let pos = fromFen(START), hist = [], redo = [];      // hist: [{ p: position before, m: move, san }]
let sel = -1, flip = false, busy = false, locked = false, legalMoves = [], rec = null, rid = 0;

// ---------- board
const boardEl = $("board"), cells = [];
for (let i = 0; i < 64; i++) { const d = document.createElement("div"); d.className = "sq"; d.dataset.i = i; boardEl.appendChild(d); cells.push(d); }
boardEl.addEventListener("click", e => { const d = e.target.closest(".sq"); if (d) onTap(+d.dataset.i); });
$("ranks").replaceChildren(...Array.from({ length: 8 }, () => document.createElement("span")));
$("files").replaceChildren(...Array.from({ length: 8 }, () => document.createElement("span")));

// Pieces are the SVG images in pieces/ (wK.svg ... bP.svg). A text symbol is shown for any image that is missing.
function pieceEl(pc) {
  const white = pc === pc.toUpperCase(), img = new Image();
  img.src = `pieces/${white ? "w" : "b"}${pc.toUpperCase()}.svg`; img.alt = ""; img.draggable = false;
  img.onerror = () => {
    const s = document.createElement("span");
    s.className = "glyph " + (white ? "w" : "b"); s.textContent = GLYPH[pc.toLowerCase()] + "︎";
    img.replaceWith(s);
  };
  return img;
}

function drawBoard() {
  const tg = new Set(sel >= 0 ? legalMoves.filter(m => m.f === sel).map(m => m.t) : []);
  const last = hist.length ? hist[hist.length - 1].m : null;
  for (let i = 0; i < 64; i++) {
    const sq = flip ? 63 - i : i, d = cells[i], pc = pos.b[sq], light = ((sq >> 3) + (sq & 7)) % 2 === 0;
    d.className = "sq " + (light ? "l" : "d") + (last && (sq === last.f || sq === last.t) ? " last" : "") +
      (sq === sel ? " sel" : "") + (tg.has(sq) ? (pc !== "." ? " tgt cap" : " tgt") : "");
    if (d.dataset.pc !== pc) { d.dataset.pc = pc; d.replaceChildren(); if (pc !== ".") d.appendChild(pieceEl(pc)); }
  }
  const files = $("files").children, ranks = $("ranks").children;
  for (let i = 0; i < 8; i++) { files[i].textContent = (flip ? "hgfedcba" : "abcdefgh")[i]; ranks[i].textContent = flip ? i + 1 : 8 - i; }
}

async function onTap(i) {
  if (busy || locked) return;
  const sq = flip ? 63 - i : i;
  if (sel >= 0) {
    const mv = legalMoves.filter(m => m.f === sel && m.t === sq);
    if (mv.length) {
      let m = mv[0];
      if (mv.length > 1) { const c = await askPromo(pos.w); m = mv.find(x => x.p === c) || mv[0]; }
      return play(m);
    }
  }
  const pc = pos.b[sq];
  sel = pc !== "." && (pc !== pc.toLowerCase()) === pos.w ? sq : -1;
  drawBoard();
}

function askPromo(white) {
  return new Promise(res => {
    const dlg = $("promo"), box = $("promoBtns"); let choice = "q";
    box.replaceChildren();
    for (const c of ["q", "r", "b", "n"]) {
      const b = document.createElement("button");
      b.appendChild(pieceEl(white ? c.toUpperCase() : c));
      b.onclick = () => { choice = c; dlg.close(); };
      box.appendChild(b);
    }
    dlg.addEventListener("close", () => res(choice), { once: true });
    dlg.showModal();
  });
}

// ---------- game flow
// + always means White is better (stored scores are for the side to move, so they are flipped when Black is to move)
const fmt = s => (Math.abs(s) > 29000 ? (s > 0 ? "mate" : "-mate") : (s > 0 ? "+" : "") + (s / 100).toFixed(2));

function renderNotation() {
  let h = "";
  hist.forEach((x, i) => { h += (i % 2 === 0 ? `${i / 2 + 1}. ` : "") + x.san + " "; });
  $("notation").textContent = h || "(start position)";
}

async function refresh() {
  const my = ++rid; busy = true; sel = -1; legalMoves = legal(pos); rec = null;
  drawBoard(); renderNotation();
  $("title").textContent = legalMoves.length ? `Best moves for ${pos.w ? "White" : "Black"}` : (inCheck(pos) ? "Checkmate" : "Stalemate");
  $("list").replaceChildren();
  if (!legalMoves.length) { $("opening").textContent = ""; busy = false; return; }
  const wait = document.createElement("div"); wait.className = "muted"; wait.textContent = "Looking up…"; $("list").append(wait);

  let r;
  try { r = await ensure(pos, uiEngine, true); }
  catch (e) { if (my === rid) { wait.textContent = "Error: " + e.message; busy = false; } return; }
  if (my !== rid) return;
  rec = r;
  const p = pos, h = hist.slice();
  const moves = [...r.moves].sort((a, b) => a.rank - b.rank);
  const names = await Promise.all(moves.map(async x => {
    if (x.opening) return x.opening;
    const m = find(p, x.uci); if (!m) return "";
    const c = await DB.getPos(keyOf(apply(p, m)));
    return c?.opening || "";
  }));
  const along = await Promise.all(h.map(x => DB.getPos(keyOf(x.p))));
  if (my !== rid) return;

  // latest named opening along the line: names stored on positions and on the book moves that were played
  let op = "";
  along.forEach((x, i) => {
    if (x?.opening) op = x.opening;
    const mv = x?.moves.find(mm => mm.uci === uci(h[i].m));
    if (mv?.opening) op = mv.opening;
  });
  if (r.opening) op = r.opening;
  $("opening").textContent = "Opening: " + (op || (Online.hasToken() ? "–" : "– (names need a Lichess token)"));

  $("list").replaceChildren(...moves.map((x, i) => {
    const d = document.createElement("div"); d.className = "card";
    const a = document.createElement("div"); a.className = "mv";
    a.textContent = (x.source === "user" ? "★ " : "") + x.san + "   " + fmt(p.w ? x.score : -x.score) + (x.source === "offline" ? "   · offline, not saved" : "");
    const b = document.createElement("div"); b.className = "op"; b.textContent = names[i] || "–";
    d.append(a, b);
    d.onclick = () => playRow(x);
    return d;
  }));
  busy = false;
}

async function play(m) {
  locked = true; busy = true;
  try {
    const p = pos, sn = san(p, m), novel = !!rec && !rec.moves.some(r => r.uci === uci(m));
    if (novel) {                                  // not in the book: store it, then build the best replies to it
      const score = await uiEngine.score(p, m);
      await DB.addUserMove(keyOf(p), toFen(p), { uci: uci(m), san: sn, score });
    }
    hist.push({ p, m, san: sn }); redo.length = 0; pos = apply(p, m);
    if (novel && hist.length < MAX_PLIES) builder.add(toFen(pos), hist.length, true);
  } finally { locked = false; }
  await refresh();
}
function playRow(x) { if (busy || locked) return; const m = find(pos, x.uci); if (m) play(m); }

const nav = fn => () => { if (locked) return; fn(); };
$("bStart").onclick = nav(() => { pos = fromFen(START); hist = []; redo = []; refresh(); });
$("bBack").onclick = nav(() => { if (!hist.length) return; const x = hist.pop(); redo.push(x); pos = x.p; refresh(); });
$("bFwd").onclick = nav(() => { if (!redo.length) return; const x = redo.pop(); hist.push(x); pos = apply(x.p, x.m); refresh(); });
$("bBest").onclick = () => { if (rec) playRow([...rec.moves].sort((a, b) => a.rank - b.rank)[0]); };
$("bFlip").onclick = () => { flip = !flip; drawBoard(); };
$("bBuild").onclick = () => { builder.add(toFen(pos), hist.length, false); updateStatus(); };
$("bStop").onclick = () => { builder.clear(); updateStatus(); };

// ---------- token, backup
$("bToken").onclick = () => { $("tokenInput").value = ""; $("tokenDlg").showModal(); };
$("tokenDlg").addEventListener("close", () => {
  if ($("tokenDlg").returnValue === "save" && $("tokenInput").value.trim()) { Online.setToken($("tokenInput").value); refresh(); updateStatus(); }
});

$("bExport").onclick = async () => {
  const all = await DB.exportAll();
  const file = new File([JSON.stringify(all)], `chess-openings-${new Date().toISOString().slice(0, 10)}.json`, { type: "application/json" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: "Chess openings database" }); return; }
  } catch (e) { if (e.name === "AbortError") return; }
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove();
};
$("bImport").onclick = () => $("importFile").click();
$("importFile").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try { const n = await DB.importAll(JSON.parse(await f.text())); alert(`Imported ${n} positions.`); refresh(); }
  catch (err) { alert("Could not import: " + err.message); }
};

// ---------- status line
async function updateStatus() {
  let n = "?"; try { n = await DB.count(); } catch { }
  $("status").textContent =
    `Database: ${n} positions (stored on this device)\n` +
    `Builder: ${builder.pending} queued, ${builder.done} looked up\n` +
    `Lichess token: ${Online.hasToken() ? "set" : "not set (cloud evaluation only)"}` +
    (Online.blocked() ? " · rate-limited, waiting" : "") + (Online.state.lastError ? `\n${Online.state.lastError}` : "");
}
setInterval(updateStatus, 1000);

// ---------- start
navigator.storage?.persist?.();
builder.start();
refresh();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { });
window.__app = { get pos() { return pos; }, get hist() { return hist; }, builder, setFen(f) { pos = fromFen(f); hist = []; redo = []; refresh(); } };   // handy for debugging in dev tools
