/* Block Drop, the third Paddleton game: an endless falling-pieces puzzle. Needs shared.js first. */
(() => {
'use strict';
const P = Paddle, BS = BlocksScoring, SC = BS.CONFIG, COLS = 10, ROWS = 20;
const RM = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };   // reduced motion: no shake, flashing or particles; popups just fade
const KEY = 'paddleton.blocks.v1', QKEY = 'paddleton.blocks.q', PKEY = 'paddleton.blocks.pending', HKEY = 'paddleton.blocks.seen';
/* Paddleton's own palette (not the classic piece colours) */
const COLORS = { I: '#8B7CFF', O: '#B8F36B', T: '#FFB45E', S: '#F27BA8', Z: '#4FE0D0', J: '#E6E9F5', L: '#FF7A59' };
const SHAPES = {
  I: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]], O: [[1, 1], [1, 1]],
  T: [[0, 1, 0], [1, 1, 1], [0, 0, 0]], S: [[0, 1, 1], [1, 1, 0], [0, 0, 0]], Z: [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
  J: [[1, 0, 0], [1, 1, 1], [0, 0, 0]], L: [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
};
const cv = document.getElementById('bcv'), ctx = cv.getContext('2d'), stage = document.getElementById('bstage'), ov = document.getElementById('bov');
const elScore = document.getElementById('bScore'), elLines = document.getElementById('bLines'), elBest = document.getElementById('bBest');
const root = document.getElementById('blocks');
const FONT = '"Press Start 2P", monospace';

let best = 0;
try { best = Number(JSON.parse(localStorage.getItem(KEY) || '{}').best) || 0; } catch (e) {}
const saveBest = () => { try { localStorage.setItem(KEY, JSON.stringify({ best })); } catch (e) {} };

let state = 'menu';   // menu | ready | play | pause | clear | over
let holds = 0, mega = 0, maxCombo = 0;
let grid, cur, hold, canHold, queue, bag, score, lines, level, pieces, activeMs, lockMs, lockMoves, dropAcc, clearRows, clearMs, readyMs = 0,
  last = performance.now(), lastRes = null, screen = null, stack = [], run = null, softBlock = false, shake = 0, combo = 0, chain = false, resumeTo = 'play', owner = null;
const held = { btn: false, key: false, drag: false };
const parts = [], pops = [];

/* ---------- sound + haptics ---------- */
let ac = null;
function audio() { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (ac && ac.state === 'suspended') ac.resume(); return ac; }
function blip(f, d = .06, type = 'square', v = .035, slide = 0) {
  if (P.isMuted()) return; const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
  o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.linearRampToValueAtTime(f + slide, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + .02);
}
function hap(kind) {   // kind: light | medium | heavy | success | error
  try {
    const tg = P.tgApp(), h = tg && tg.HapticFeedback;
    if (h) { if (kind === 'success' || kind === 'error') h.notificationOccurred(kind); else h.impactOccurred(kind); }
    else if (navigator.vibrate) navigator.vibrate(kind === 'heavy' ? 40 : kind === 'medium' ? 22 : kind === 'error' ? [30, 40, 30] : kind === 'success' ? [15, 30, 15] : 8);
  } catch (e) {}
}

/* ---------- pieces ---------- */
const rot = m => m.map((_, y) => m.map((__, x) => m[m.length - 1 - x][y]));
const fresh = k => ({ k, m: SHAPES[k].map(r => r.slice()), x: Math.floor((COLS - SHAPES[k][0].length) / 2), y: 0 });
function refill() { const b = Object.keys(SHAPES); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } bag = bag.concat(b); }
function nextKind() { if (bag.length < 2) refill(); return bag.shift(); }
function fits(m, x, y) {
  for (let r = 0; r < m.length; r++) for (let c = 0; c < m[r].length; c++) {
    if (!m[r][c]) continue; const gx = x + c, gy = y + r;
    if (gx < 0 || gx >= COLS || gy >= ROWS) return false; if (gy >= 0 && grid[gy][gx]) return false;
  }
  return true;
}
function spawn(kind) {
  cur = fresh(kind || queue.shift()); while (queue.length < 4) queue.push(nextKind());
  canHold = kind ? false : true; lockMs = 0; lockMoves = 0; dropAcc = 0;
  if (!fits(cur.m, cur.x, cur.y)) { gameOver(); return false; }
  return true;
}
const ghostY = () => { let y = cur.y; while (fits(cur.m, cur.x, y + 1)) y++; return y; };
const gravityMs = () => Math.max(60, Math.round(800 * Math.pow(0.85, level - 1)));
const rid = () => { try { return Array.from(crypto.getRandomValues(new Uint8Array(10)), b => b.toString(16).padStart(2, '0')).join(''); } catch (e) { return ('r' + Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 24); } };

function newRun() {
  grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null)); bag = []; queue = []; while (queue.length < 5) queue.push(nextKind());
  hold = null; score = 0; lines = 0; level = 1; pieces = 0; activeMs = 0; clearRows = null; clearMs = 0; lastRes = null; cur = null;
  parts.length = 0; pops.length = 0; shake = 0; softBlock = false; combo = 0; chain = false; owner = null; run = { sid: rid(), done: false }; holds = 0; mega = 0; maxCombo = 0;
  clearPending(); hud(); state = 'ready'; readyMs = 1500; last = performance.now(); blip(330, .08);
}
// Header numbers stay short enough for a 320px phone: 9,999 then 12.3K, 123K, 1.2M
function fmt(n) {
  n = Math.max(0, Math.round(n || 0));
  if (n < 10000) return n.toLocaleString();
  if (n < 99950) return (n / 1000).toFixed(1) + 'K';      // 12.3K
  if (n < 999500) return Math.round(n / 1000) + 'K';      // 100K ... 999K, never 1000K
  return (n / 1e6).toFixed(1) + 'M';                      // 1.0M, 1.2M, 10.0M
}
function hud() {
  const set = (el, v) => { el.textContent = fmt(v); el.title = (v || 0).toLocaleString(); };
  set(elScore, score || 0); set(elLines, lines || 0); set(elBest, Math.max(best, score || 0));
}

/* ---------- actions ---------- */
function move(dx) { if (state !== 'play') return; if (fits(cur.m, cur.x + dx, cur.y)) { cur.x += dx; touchLock(); blip(220, .02, 'square', .015); } }
function touchLock() { if (!fits(cur.m, cur.x, cur.y + 1) && lockMoves < 14) { lockMs = 0; lockMoves++; } }
function rotate() {
  if (state !== 'play' || cur.k === 'O') return; const m = rot(cur.m);
  for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1], [-1, -1], [1, -1]]) {
    if (fits(m, cur.x + dx, cur.y + dy)) { cur.m = m; cur.x += dx; cur.y += dy; touchLock(); blip(520, .03, 'square', .02); return; }
  }
}
// Soft drop only moves the piece. Locking still waits for the normal lock delay. Ignored after a lock until the control is released.
function soft() { if (state !== 'play' || softBlock) return; if (fits(cur.m, cur.x, cur.y + 1)) { cur.y++; score += SC.soft; dropAcc = 0; hud(); } }
function hard() {
  if (state !== 'play') return; let n = 0; while (fits(cur.m, cur.x, cur.y + 1)) { cur.y++; n++; } score += n * SC.hard; blip(140, .09, 'square', .05, -60); kick(3); lock();
}
function doHold() {
  if (state !== 'play' || !canHold) return; const k = cur.k;
  if (hold) { const h = hold; hold = k; spawn(h); } else { hold = k; spawn(); }
  canHold = false; holds++; blip(400, .04); hap('light');
}
const anyHeld = () => held.btn || held.key || held.drag;
function release(what) { held[what] = false; if (!anyHeld()) softBlock = false; }
function lock() {
    for (let r = 0; r < cur.m.length; r++) for (let c = 0; c < cur.m[r].length; c++) if (cur.m[r][c]) { const gy = cur.y + r; if (gy >= 0) grid[gy][cur.x + c] = cur.k; }
  pieces++; softBlock = anyHeld();   // a held soft drop must not carry into the next piece
  const full = []; for (let y = 0; y < ROWS; y++) if (grid[y].every(Boolean)) full.push(y);
  if (full.length) {
    clearRows = full; clearMs = 0; state = 'clear'; burst(full, cur.k); cur = null;
    blip(660, .12, 'square', .05, 200 + full.length * 120);
    if (full.length === 4) { mega++; pop('MEGA CLEAR', '#B8F36B'); hap('success'); kick(9); blip(880, .25, 'square', .05, 300); } else { hap('medium'); kick(2 + full.length); }
  } else { combo = 0; hap('light'); hud(); spawn(); }   // a piece that clears nothing ends the combo (the 4-line chain survives, like back-to-back)
}
function finishClear() {
  const n = clearRows.length, lv = level; grid = grid.filter((_, y) => !clearRows.includes(y)); while (grid.length < ROWS) grid.unshift(Array(COLS).fill(null));
  score += BS.clearScore(n, level, combo, chain); combo++; chain = n === 4; lines += n; maxCombo = Math.max(maxCombo, combo); level = 1 + Math.floor(lines / 10); clearRows = null; hud(); state = 'play'; last = performance.now();
  if (level > lv) { pop('LEVEL ' + level, '#8B7CFF'); blip(740, .2, 'square', .04, 260); }
  spawn();
}

/* ---------- juice ---------- */
function kick(n) { if (!RM.matches) shake = Math.max(shake, n); }
function burst(rows, kind) {
  if (RM.matches) return;
  rows.forEach(y => { for (let x = 0; x < COLS; x++) { const col = COLORS[grid[y][x]] || COLORS[kind], k = rows.length === 4 ? 3 : 2;
    for (let i = 0; i < k; i++) parts.push({ x: x + .5, y: y + .5, vx: (Math.random() - .5) * 9, vy: -Math.random() * 7 - 1, life: 1, d: .7 + Math.random() * .5, col, s: Math.random() < .5 ? 1 : .6 }); } });
  if (parts.length > 400) parts.splice(0, parts.length - 400);
}
function pop(text, color) { if (pops.length < 4) pops.push({ text, color, t: 0, dur: 1000 }); }   // a queue: only pops[0] is shown, so popups never overlap

/* ---------- finish ---------- */
function result(fin) { return { score, lines, level, pieces, holds, mega, combo: maxCombo, secs: Math.max(5, Math.round(activeMs / 1000)), fresh: score > best, status: score > 0 && pieces >= 4 ? 'sending' : 'none', sid: run && run.sid, fin }; }
function finalize() {   // one place that ends a run: game over, quit, restart, leaving. Safe to call twice.
  if (!run || run.done) return null; run.done = true; clearPending();
  const res = result(); if (res.fresh) { best = res.score; saveBest(); } lastRes = res; hud();
  if (res.status === 'sending') submit({ sid: run.sid, score: res.score, lines: res.lines, pieces: res.pieces, secs: res.secs, level: res.level, mega: res.mega, combo: res.combo, holds: res.holds }, res);
  return res;
}
function gameOver() {
  state = 'over'; cur = null; blip(110, .4, 'sawtooth', .05, -70); hap('error');
  const res = finalize() || lastRes || result(); setTimeout(() => { if (state === 'over') showOver(res); }, 450);
}
function abandon() { if (run && !run.done && (state === 'play' || state === 'pause' || state === 'clear')) { finalize(); } }
function snapshot() {   // in case the app is closed while paused, the run is sent next time
  if (!run || run.done || pieces < 4 || score < 1) return;
  try { localStorage.setItem(PKEY, JSON.stringify({ sid: run.sid, score, lines, pieces, secs: Math.max(5, Math.round(activeMs / 1000)), level, mega, combo: maxCombo, holds })); } catch (e) {}
}
function clearPending() { try { localStorage.removeItem(PKEY); } catch (e) {} }

/* ---------- submitting, with retries ---------- */
const qGet = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]').filter(x => x && x.sid); } catch (e) { return []; } };
const qSet = a => { try { localStorage.setItem(QKEY, JSON.stringify(a.slice(-8))); } catch (e) {} };
const inflight = new Set(), DELAYS = [3000, 8000, 20000, 45000];
function submit(entry, res, tries = 0) {
  if (inflight.has(entry.sid)) return; inflight.add(entry.sid);
  if (!qGet().some(x => x.sid === entry.sid)) qSet(qGet().concat([entry]));   // saved first, so a closed app never loses it
  P.api('POST', Object.assign({ name: P.guest.name, gid: P.guest.id, mode: 'run' }, entry), 'blocks').then(r => {
    inflight.delete(entry.sid); qSet(qGet().filter(x => x.sid !== entry.sid)); P.showProgress(r.progress);
    if (res) { res.status = 'ok'; res.rank = r.rank; res.total = r.total; paint(res); P.api('GET', null, 'blocks').then(b => { res.top = b.top; res.me = b.me; paint(res); }).catch(() => {}); }
    flushQueue();
  }).catch(err => {
    inflight.delete(entry.sid);
    if (/http 4\d\d/.test(String(err && err.message)) && !/http 429/.test(String(err.message))) { qSet(qGet().filter(x => x.sid !== entry.sid)); if (res) { res.status = 'rejected'; paint(res); } return; }
    if (res) { res.status = 'retry'; paint(res); }
    if (tries < DELAYS.length) setTimeout(() => submit(entry, res, tries + 1), DELAYS[tries]); else if (res) { res.status = 'offline'; paint(res); }
  });
}
function flushQueue() { qGet().forEach(e => { if (!inflight.has(e.sid)) submit(e, null, 1); }); }
function flushPending() {
  try { const p = JSON.parse(localStorage.getItem(PKEY) || 'null'); clearPending(); if (p && p.sid && !(run && p.sid === run.sid)) { qSet(qGet().filter(x => x.sid !== p.sid).concat([p])); } } catch (e) {}
  flushQueue();
}
addEventListener('online', flushQueue);

/* ---------- layout (whole device pixels so the blocks stay crisp) ---------- */
// Narrow screens: Hold / Next / Level in a strip above the board. Wide screens: a side panel beside the board. Whichever gives bigger blocks wins.
let L = { mode: 'top', c: 24, pad: 7, cw: 260, ch: 600, fx: 7, fy: 74, box: null, dpr: 1 };
function layout(rw, rh, dpr) {
  const W = Math.max(1, rw * dpr), H = Math.max(1, rh * dpr);
  const mk = mode => {
    let c = Math.max(8, Math.floor(mode === 'top' ? Math.min(W / 10.6, H / 23.5) : Math.min(W / 16.2, H / 20.7))), o;
    const calc = () => {
      const pad = Math.max(3, Math.round(c * .28));
      if (mode === 'top') { const sh = Math.round(c * 2.5); o = { mode, c, pad, cw: COLS * c + 2 * pad, ch: sh + ROWS * c + 3 * pad, fx: pad, fy: 2 * pad + sh, sh }; }
      else { const sw = Math.round(c * 4.8); o = { mode, c, pad, cw: COLS * c + sw + 3 * pad, ch: ROWS * c + 2 * pad, fx: pad, fy: pad, sw }; }
    };
    calc(); while ((o.cw > W || o.ch > H) && c > 8) { c--; calc(); } return o;
  };
  const top = mk('top'), side = rw >= 560 ? mk('side') : null, o = side && side.c > top.c ? side : top, c = o.c, pad = o.pad;
  if (o.mode === 'top') {
    const hw = Math.round(c * 2.6), lw = Math.round(c * 2.3), nw = COLS * c - hw - lw - 2 * pad;
    o.box = { hold: { x: pad, y: pad, w: hw, h: o.sh }, next: { x: pad + hw + pad, y: pad, w: nw, h: o.sh, dir: 'h' }, level: { x: pad + hw + nw + 2 * pad, y: pad, w: lw, h: o.sh } };
  } else {
    const x = o.fx + COLS * c + pad, w = o.sw, h1 = Math.round(c * 3.4), h2 = Math.round(c * 9.4), h3 = Math.round(c * 2.6);
    o.box = { hold: { x, y: pad, w, h: h1 }, next: { x, y: pad + h1 + pad, w, h: h2, dir: 'v' }, level: { x, y: pad + h1 + h2 + 2 * pad, w, h: h3 } };
  }
  o.dpr = dpr; L = o;
}
function fit() {
  const r = stage.getBoundingClientRect(); if (!r.width || !r.height) return;
  layout(r.width, r.height, Math.min(3, window.devicePixelRatio || 1));
  cv.width = L.cw; cv.height = L.ch; cv.style.width = (L.cw / L.dpr) + 'px'; cv.style.height = (L.ch / L.dpr) + 'px'; root.dataset.mode = L.mode;
}

/* ---------- draw ---------- */
// Hand-made pixel look: dark outline, notched corners, a bevel and a small pixel pattern per piece (8x8 grid; l = light pixel, d = dark pixel)
const PATTERN = {
  I: [[2, 2, 'l'], [3, 3, 'l'], [4, 4, 'l'], [5, 5, 'l']], O: [[3, 3, 'l'], [4, 3, 'l'], [3, 4, 'l'], [4, 4, 'l']],
  T: [[3, 2, 'l'], [2, 3, 'l'], [4, 3, 'l'], [3, 4, 'l']], S: [[2, 2, 'd'], [4, 2, 'd'], [3, 3, 'd'], [2, 4, 'd'], [4, 4, 'd']],
  Z: [[2, 3, 'l'], [3, 3, 'l'], [4, 3, 'l'], [5, 3, 'l'], [3, 5, 'd'], [4, 5, 'd']], J: [[2, 2, 'l'], [3, 2, 'l'], [2, 3, 'l']], L: [[5, 2, 'l'], [4, 3, 'l'], [3, 4, 'l'], [2, 5, 'l']],
};
function blk(x, y, s, color, a = 1, kind) {
  x = Math.round(x); y = Math.round(y); s = Math.round(s); const u = Math.max(1, Math.round(s / 8)), i = s - 2 * u;
  ctx.globalAlpha = a; ctx.fillStyle = '#0d0f16'; ctx.fillRect(x, y, s, s);
  ctx.fillStyle = color; ctx.fillRect(x + u, y + u, i, i);
  ctx.fillStyle = 'rgba(255,255,255,.34)'; ctx.fillRect(x + u, y + u, i, u); ctx.fillRect(x + u, y + u, u, i);
  ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fillRect(x + u, y + s - 2 * u, i, u); ctx.fillRect(x + s - 2 * u, y + u, u, i);
  const pat = PATTERN[kind]; if (pat && s >= 12) pat.forEach(([px, py, t]) => { ctx.fillStyle = t === 'l' ? 'rgba(255,255,255,.42)' : 'rgba(0,0,0,.24)'; ctx.fillRect(x + px * u, y + py * u, u, u); });
  ctx.fillStyle = '#0d0f16'; ctx.fillRect(x, y, u, u); ctx.fillRect(x + s - u, y, u, u); ctx.fillRect(x, y + s - u, u, u); ctx.fillRect(x + s - u, y + s - u, u, u);   // notched corners
  ctx.globalAlpha = 1;
}
function panel(b, label, fs) {
  ctx.fillStyle = '#222531'; ctx.fillRect(b.x, b.y, b.w, b.h); ctx.fillStyle = '#A6AABC'; ctx.font = fs + 'px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(label, b.x + b.w / 2, b.y + Math.round(fs * .7));
}
function mini(kind, cx, cy, s, a = 1) {
  if (!kind) return; const m = SHAPES[kind]; let x0 = 9, x1 = -1, y0 = 9, y1 = -1;
  m.forEach((row, r) => row.forEach((v, c) => { if (v) { x0 = Math.min(x0, c); x1 = Math.max(x1, c); y0 = Math.min(y0, r); y1 = Math.max(y1, r); } }));
  const w = (x1 - x0 + 1) * s, h = (y1 - y0 + 1) * s;
  m.forEach((row, r) => row.forEach((v, c) => { if (v) blk(cx - w / 2 + (c - x0) * s, cy - h / 2 + (r - y0) * s, s, COLORS[kind], a, kind); }));
}
function draw() {
  const { c, pad, cw, ch, fx, fy, box } = L, fw = COLS * c, fh = ROWS * c, fs = Math.max(7, Math.round(c * .36)), still = RM.matches;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#171923'; ctx.fillRect(0, 0, cw, ch);
  panel(box.hold, 'HOLD', fs); panel(box.next, 'NEXT', fs); panel(box.level, 'LEVEL', fs);
  const mid = b => b.y + Math.round(b.h * (L.mode === 'top' ? .62 : .58));
  if (hold) mini(hold, box.hold.x + box.hold.w / 2, mid(box.hold), Math.round(c * (L.mode === 'top' ? .5 : .62)), canHold ? 1 : .35);
  if (queue) {
    const nb = box.next;
    if (nb.dir === 'h') { const slot = nb.w / 3, ms = Math.max(3, Math.min(Math.round(c * .4), Math.floor((slot - 4) / 4))); for (let i = 0; i < 3; i++) mini(queue[i], nb.x + slot * (i + .5), mid(nb), ms); }
    else { const top = nb.y + Math.round(fs * 2.4), slot = (nb.h - Math.round(fs * 2.4)) / 3, ms = Math.max(3, Math.min(Math.round(c * .62), Math.floor((nb.w - 6) / 4))); for (let i = 0; i < 3; i++) mini(queue[i], nb.x + nb.w / 2, top + slot * (i + .5), ms); }
  }
  ctx.fillStyle = '#fff'; ctx.font = Math.round(c * .6) + 'px ' + FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillText(String(level || 1), box.level.x + box.level.w / 2, box.level.y + Math.round(box.level.h * .62));
  // field (shakes a little on big moments, unless reduced motion is on)
  ctx.save(); if (!still && shake > .3) ctx.translate(Math.round((Math.random() - .5) * shake * L.dpr), Math.round((Math.random() - .5) * shake * L.dpr));
  ctx.fillStyle = '#10121a'; ctx.fillRect(fx, fy, fw, fh);
  ctx.fillStyle = 'rgba(255,255,255,.045)'; for (let x = 1; x < COLS; x++) ctx.fillRect(fx + x * c, fy, 1, fh); for (let y = 1; y < ROWS; y++) ctx.fillRect(fx, fy + y * c, fw, 1);
  if (grid) for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (grid[y][x] && !(clearRows && clearRows.includes(y))) blk(fx + x * c, fy + y * c, c, COLORS[grid[y][x]], 1, grid[y][x]);
  if (clearRows) {
    const a = still ? Math.max(0, .6 * (1 - clearMs / 220)) : .35 + .65 * Math.abs(Math.sin(clearMs / 40));   // reduced motion: one simple fade, no flashing
    clearRows.forEach(y => { for (let x = 0; x < COLS; x++) blk(fx + x * c, fy + y * c, c, COLORS[grid[y][x]] || '#fff', 1, grid[y][x]); ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fillRect(fx, fy + y * c, fw, c); });
  }
  if (cur && state !== 'over') {
    const gy = ghostY(), o = Math.max(1, Math.round(c / 10));
    for (let r = 0; r < cur.m.length; r++) for (let q = 0; q < cur.m[r].length; q++) if (cur.m[r][q]) {
      if (gy + r >= 0) { ctx.globalAlpha = .5; ctx.fillStyle = COLORS[cur.k]; const gx = fx + (cur.x + q) * c, gyy = fy + (gy + r) * c; ctx.fillRect(gx, gyy, c, o); ctx.fillRect(gx, gyy + c - o, c, o); ctx.fillRect(gx, gyy, o, c); ctx.fillRect(gx + c - o, gyy, o, c); ctx.globalAlpha = 1; }
      if (cur.y + r >= 0) blk(fx + (cur.x + q) * c, fy + (cur.y + r) * c, c, COLORS[cur.k], 1, cur.k);
    }
  }
  parts.forEach(p => { const s = Math.max(2, Math.round(c * .22 * p.s * p.life)); ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.col; ctx.fillRect(Math.round(fx + p.x * c), Math.round(fy + p.y * c), s, s); }); ctx.globalAlpha = 1;
  if (state === 'ready' || (state === 'pause' && resumeTo === 'ready')) { const n = Math.ceil(readyMs / 500); ctx.fillStyle = 'rgba(16,18,26,.55)'; ctx.fillRect(fx, fy, fw, fh); ctx.fillStyle = '#B8F36B'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = Math.round(c * 2.2) + 'px ' + FONT; ctx.fillText(n > 0 ? String(n) : '', fx + fw / 2, fy + fh * .38);
    if (!seenHint()) { ctx.fillStyle = '#eceef2'; ctx.font = Math.max(7, Math.round(c * .36)) + 'px ' + FONT; ['Drag left or right to move', 'Tap to rotate', 'Flick down to drop'].forEach((t, i) => ctx.fillText(t, fx + fw / 2, fy + fh * .56 + i * c * .9)); } }
  ctx.restore();
  const p = pops[0];   // one popup at a time, sized to fit inside the board
  if (p) {
    const k = p.t / p.dur, a = Math.max(0, k < .12 ? k / .12 : k > .7 ? 1 - (k - .7) / .3 : 1), sc = still ? 1 : (k < .15 ? .7 + k / .15 * .3 : 1);
    let px = Math.max(8, Math.round(c * .95 * sc)); ctx.font = px + 'px ' + FONT; const w = ctx.measureText(p.text).width, maxW = fw * .84; if (w > maxW) { px = Math.max(6, Math.floor(px * maxW / w)); }
    ctx.save(); ctx.globalAlpha = a; ctx.translate(fx + fw / 2, fy + fh * .4 - (still ? 0 : k * c * 2)); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = px + 'px ' + FONT;
    ctx.lineWidth = Math.max(3, px * .22); ctx.strokeStyle = '#0d0f16'; ctx.lineJoin = 'round'; ctx.strokeText(p.text, 0, 0); ctx.fillStyle = p.color; ctx.fillText(p.text, 0, 0); ctx.restore();
  }
}
const seenHint = () => { try { return localStorage.getItem(HKEY) === '1'; } catch (e) { return true; } };

/* ---------- screens ---------- */
function showOv(html) { ov.innerHTML = html; ov.hidden = false; ov.scrollTop = 0; }
function hideOv() { ov.hidden = true; ov.innerHTML = ''; }
function go(fn) { stack.push(screen || showHome); fn(); }
function showHome() {
  abandon(); state = 'menu'; stack = []; screen = showHome; grid = null; cur = null; hold = null; queue = null; score = 0; lines = 0; level = 1; parts.length = 0; pops.length = 0; hud();
  showOv(`<div class="card home"><div class="brand"><h1>BLOCK<em>DROP</em></h1><p class="sub">One endless run. Clear lines, survive the speed-up.</p></div>
    <div class="menu"><button class="btn xl" data-act="play">Play</button>
      <div class="grid2"><button class="btn alt" data-act="board">Leaderboard</button><button class="btn alt" data-act="how">How to play</button>
      <button class="btn alt" data-act="sound">Sound: ${P.isMuted() ? 'Off' : 'On'}</button><button class="btn alt" data-act="hub">Main menu</button></div></div>
    <p class="sub center">${best ? 'Your best: ' + best.toLocaleString() + ' pts' : 'Swipe or use the buttons to play.'}</p></div>`);
}
function showHow() {
  screen = showHow;
  showOv(`<div class="card"><h2>How to play</h2><p class="sub">Fit the falling pieces into complete rows. A full row disappears and scores points. The game ends when the stack reaches the top.</p>
    <p class="sub"><b>Buttons:</b> ◀ ▶ move, ⟳ rotate, ▼ soft drop, ⤓ hard drop, HOLD saves a piece for later.<br><b>Swipes:</b> drag left or right to move, tap to rotate, drag down to speed up, flick down to drop.<br><b>Keys:</b> arrows or WASD, Space to drop, C to hold, P to pause.</p>
    <p class="sub">Clearing 4 rows at once scores the most. The speed rises every 10 lines.</p><div class="row"><button class="btn alt" data-act="back">Back</button></div></div>`);
}
function showBoard() {
  screen = showBoard;
  showOv(`<div class="card"><h2>Block Drop leaderboard</h2><p class="sub">Each player's best single run.</p>${P.nameField()}<div id="bLb"></div><div class="row"><button class="btn alt" data-act="back">Back</button></div></div>`);
  P.loadBoard(document.getElementById('bLb'), 'blocks', { empty: 'No scores yet. Play a run to be first.', limit: 10 });
}
function showPause() {
  if (state !== 'play' && state !== 'ready') return; resumeTo = state; state = 'pause'; screen = showPause; stack = []; owner = null; snapshot();
  showOv(`<div class="card"><h2>Paused</h2><div class="menu"><button class="btn xl" data-act="resume">Resume</button>
    <div class="grid2"><button class="btn alt" data-act="restart">Restart</button><button class="btn alt" data-act="sound">Sound: ${P.isMuted() ? 'Off' : 'On'}</button>
    <button class="btn alt" data-act="menu">Block Drop menu</button><button class="btn alt" data-act="hub">← Main menu</button></div></div></div>`);
}
function resume() { if (state === 'pause') { state = resumeTo; last = performance.now(); clearPending(); hideOv(); } }
function paint(r) {
  const el = document.getElementById('bRank'); if (!el || r !== lastRes) return;
  el.textContent = { sending: 'Posting your score…', retry: 'Connection lost. Retrying…', offline: 'Could not reach the leaderboard. Your run is saved and will be sent when you are back online.', rejected: 'That run could not be verified.',
    ok: r.rank ? 'Leaderboard: #' + r.rank + ' with a best of ' + r.total.toLocaleString() : '' }[r.status] || '';
  const mb = document.getElementById('bMini'); if (mb && r.top) mb.innerHTML = '<p class="lab">Top players</p>' + P.boardRows(r.top.slice(0, 3));
}
function showOver(r) {
  screen = () => showOver(r);
  showOv(`<div class="card over"><h2>Game over</h2><div class="big" style="letter-spacing:0">${r.score.toLocaleString()}</div>
    <p class="sub">${r.lines} ${r.lines === 1 ? 'line' : 'lines'} · level ${r.level} · ${r.secs}s. ${r.fresh && r.score ? '<b>New best!</b>' : 'Best: ' + best.toLocaleString()}</p>
    <p class="sub" id="bRank"></p>
    <div class="menu"><button class="btn xl" data-act="restart">Play again</button>
      <button class="btn alt" data-act="challenge">Challenge a friend</button>
      <div class="grid2"><button class="btn alt" data-act="share">Share</button><button class="btn alt" data-act="board">Leaderboard</button>
      <button class="btn alt" data-act="menu">Block Drop menu</button><button class="btn alt" data-act="hub">Main menu</button></div></div><div id="bMini"></div></div>`);
  paint(r);
}
function toHub() { abandon(); state = 'menu'; P.goHome = true; P.view('hub'); }   // back to the Paddleton home screen, not a game's details page
ov.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return; audio();
  switch (b.dataset.act) {
    case 'play': case 'restart': abandon(); hideOv(); newRun(); break;
    case 'board': go(showBoard); break;
    case 'how': go(showHow); break;
    case 'challenge': { const r = lastRes || {}; P.challengeFriend({ game: 'blocks', score: r.score || 0, lines: r.lines || 0, level: r.level || 0, rank: r.rank || 0 }); break; }
    case 'share': P.share(lastRes && lastRes.score ? `I scored ${lastRes.score.toLocaleString()} in Block Drop on Paddleton (${lastRes.lines} lines). Can you beat me?` : 'Play Block Drop and more on Paddleton!'); break;
    case 'sound': P.setMuted(!P.isMuted()); b.textContent = 'Sound: ' + (P.isMuted() ? 'Off' : 'On'); break;
    case 'back': (stack.pop() || showHome)(); break;
    case 'menu': showHome(); break;
    case 'hub': toHub(); break;
    case 'resume': resume(); break;
  }
});

/* ---------- input ---------- */
const STEP = { left: () => move(-1), right: () => move(1), soft };
const KEYS = { arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', arrowdown: 'soft', s: 'soft', arrowup: () => rotate(), w: () => rotate(), x: () => rotate(), z: () => { rotate(); rotate(); rotate(); }, ' ': () => hard(), c: () => doHold(), shift: () => doHold() };
addEventListener('keydown', e => {
  if (root.hidden) return; const k = (e.key || '').toLowerCase(), f = KEYS[k];
  if (f && state === 'play') { e.preventDefault(); if (typeof f === 'string') { if (f === 'soft') held.key = true; STEP[f](); } else if (!e.repeat) f(); }
  else if (!e.repeat && (k === 'p' || k === 'escape')) { state === 'pause' ? resume() : showPause(); }
});
addEventListener('keyup', e => { const k = (e.key || '').toLowerCase(); if (k === 'arrowdown' || k === 's') release('key'); });
const ACTIONS = { left: () => move(-1), right: () => move(1), rotate, soft, drop: hard, hold: doHold };
document.querySelectorAll('#bpad [data-b]').forEach(btn => {
  const name = btn.dataset.b, f = ACTIONS[name], rep = name === 'left' || name === 'right' || name === 'soft'; let t1, t2;
  const stop = e => { clearTimeout(t1); clearInterval(t2); if (name === 'soft') release('btn'); if (e && owner === e.pointerId) owner = null; };
  btn.addEventListener('pointerdown', e => { e.preventDefault(); if (!claim(e)) return; audio(); if (name === 'soft') held.btn = true; f(); if (rep) { t1 = setTimeout(() => { t2 = setInterval(f, name === 'soft' ? 45 : 70); }, 170); } });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => btn.addEventListener(ev, stop));
});
// Only the first finger controls the piece: while one touch is down, any other touch is ignored (mouse is always allowed)
function claim(e) { if (e.pointerType === 'mouse') return true; if (owner !== null && owner !== e.pointerId) return false; owner = e.pointerId; return true; }
let sw = null;   // swipes on the playfield: the first clear direction wins and the swipe stays on that axis
cv.addEventListener('pointerdown', e => { if (!claim(e) || sw) return; audio(); sw = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), axis: null, ax: e.clientX, ay: e.clientY }; try { cv.setPointerCapture(e.pointerId); } catch (_) {} });
cv.addEventListener('pointermove', e => {
  if (!sw || e.pointerId !== sw.id || state !== 'play') return; const cell = L.c / L.dpr, dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  if (!sw.axis) { if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return; sw.axis = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'; sw.ax = e.clientX; sw.ay = e.clientY; if (sw.axis === 'v') held.drag = true; }
  if (sw.axis === 'h') { while (e.clientX - sw.ax > cell * .9) { move(1); sw.ax += cell; } while (sw.ax - e.clientX > cell * .9) { move(-1); sw.ax -= cell; } }
  else while (e.clientY - sw.ay > cell * .9) { soft(); sw.ay += cell; }
});
const endSwipe = e => { if (e && sw && e.pointerId !== sw.id) return; if (e && owner === e.pointerId) owner = null; sw = null; release('drag'); };
cv.addEventListener('pointerup', e => {
  if (!sw || e.pointerId !== sw.id) return; const dx = e.clientX - sw.x, dy = e.clientY - sw.y, dt = performance.now() - sw.t;
  if (!sw.axis && Math.hypot(dx, dy) < 12) rotate(); else if (sw.axis === 'v' && dy > 80 && dt < 240) hard();
  endSwipe(e);
});
cv.addEventListener('pointercancel', endSwipe);
document.getElementById('bMenu').onclick = () => { if (state === 'play' || state === 'ready') showPause(); else if (state === 'pause') resume(); };
const sBtn = document.getElementById('bSound');
const renderSnd = () => { sBtn.textContent = P.isMuted() ? '✕' : '♪'; sBtn.style.opacity = P.isMuted() ? .5 : 1; };
sBtn.onclick = () => P.setMuted(!P.isMuted()); P.onSound(renderSnd);
document.addEventListener('visibilitychange', () => { if (document.hidden && !root.hidden) showPause(); });
addEventListener('pagehide', () => { if (state === 'play') showPause(); });

/* Telegram's own Back button: first press pauses, second press leaves (the run is submitted) */
function onBack() {
  if (state === 'play') showPause();
  else if (state === 'ready') showPause();
  else if (state === 'pause' || state === 'over' || state === 'menu') toHub();
}
function backBtn(on) { try { const b = P.tgApp() && P.tgApp().BackButton; if (!b) return; if (on) { b.onClick(onBack); b.show(); } else { b.offClick(onBack); b.hide(); } } catch (e) {} }

/* ---------- loop ---------- */
function frame(t) {
  requestAnimationFrame(frame);
  if (root.hidden) { last = t; return; }
  const dt = Math.min(100, t - last); last = t;
  for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.vy += 22 * dt / 1000; p.x += p.vx * dt / 1000; p.y += p.vy * dt / 1000; p.life -= dt / 1000 / p.d; if (p.life <= 0) parts.splice(i, 1); }
  if (pops[0]) { pops[0].t += dt; if (pops[0].t > pops[0].dur) pops.shift(); }
  shake = RM.matches ? 0 : Math.max(0, shake - dt / 40);
  if (state === 'ready') { readyMs -= dt; if (readyMs <= 0) { try { localStorage.setItem(HKEY, '1'); } catch (e) {} state = 'play'; spawn(); } }
  else if (state === 'play' && cur) {
    activeMs += dt; dropAcc += dt;
    if (fits(cur.m, cur.x, cur.y + 1)) { lockMs = 0; while (dropAcc >= gravityMs()) { dropAcc -= gravityMs(); if (fits(cur.m, cur.x, cur.y + 1)) cur.y++; else break; } }
    else { lockMs += dt; if (lockMs >= 450) lock(); }
  } else if (state === 'clear') { activeMs += dt; clearMs += dt; if (clearMs > 220) finishClear(); }
  draw();
}
addEventListener('resize', fit); if (window.ResizeObserver) new ResizeObserver(fit).observe(stage);
requestAnimationFrame(frame);
function restore() { P.fetchBests('blocks').then(b => { if (b.best > best) { best = b.best; saveBest(); hud(); } }).catch(() => {}); }
// Opening the game starts a run straight away; the menu is one tap away from the pause screen.
P.views.blocks = { enter() { fit(); renderSnd(); backBtn(true); flushPending(); restore(); hideOv(); stack = []; screen = null; newRun(); }, leave() { abandon(); state = 'menu'; backBtn(false); } };
window.__blocks = { get state() { return state; }, get score() { return score; }, get lines() { return lines; }, get grid() { return grid; }, get cur() { return cur; }, get L() { return L; }, get pops() { return pops; }, get parts() { return parts.length; }, get softBlock() { return softBlock; },
  move, rotate, soft, hard, doHold, newRun, gameOver, showPause, resume, onBack, submit, flushQueue, qGet, skipReady: () => { readyMs = 0; },
  setScore: v => { score = v; }, setLines: v => { lines = v; level = 1 + Math.floor(lines / 10); }, setPieces: v => { pieces = v; }, fill: rows => { rows.forEach(y => { grid[y] = Array(COLS).fill('I'); grid[y][0] = null; }); } };
})();
