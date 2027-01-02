// Progression engine: XP, levels, achievements, daily challenges. Called from the score API after a validated score.
// Safe by design: it only runs when PROGRESSION=on, every award is idempotent, and a failure here never blocks a score.
const { redis, day } = require('../_lib');
const C = require('./config');

const enabled = () => process.env.PROGRESSION === 'on';
const obj = fl => { const o = {}; for (let i = 0; i < (fl || []).length; i += 2) o[fl[i]] = fl[i + 1]; return o; };
const keys = id => ({ sk: 'p:stats:' + id, ak: 'p:ach:' + id, lk: 'p:ledger:' + id });
const dayKey = (id, d) => 'p:day:' + id + ':' + d, chKey = (id, d) => 'p:dc:' + d + ':' + id;

function levelInfo(xp) {
  const L = C.LEVELS, last = L[L.length - 1];
  if (xp >= last.xp) {
    const extra = Math.floor((xp - last.xp) / C.BEYOND), base = last.xp + extra * C.BEYOND;
    return { n: last.n + extra, name: extra ? 'Legend ' + extra : last.name, xp, base, next: { n: last.n + extra + 1, name: 'Legend ' + (extra + 1), at: base + C.BEYOND }, pct: Math.floor((xp - base) / C.BEYOND * 100) };
  }
  let i = 0; for (let k = 0; k < L.length; k++) if (xp >= L[k].xp) i = k;
  const cur = L[i], nxt = L[i + 1];
  return { n: cur.n, name: cur.name, xp, base: cur.xp, next: { n: nxt.n, name: nxt.name, at: nxt.xp }, pct: Math.floor((xp - cur.xp) / (nxt.xp - cur.xp) * 100) };
}

const hash = s => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
function todaysChallenges(d) {   // one per difficulty, the same for every player, changes at 00:00 UTC
  return ['easy', 'medium', 'hard'].map(df => {
    const pool = d < C.NEW_FROM ? C.LEGACY[df].map(id => C.CHALLENGES.find(c => c.id === id)).filter(Boolean) : C.CHALLENGES.filter(c => c.difficulty === df);
    return pool.length ? pool[hash(d + df) % pool.length] : null;
  }).filter(Boolean);
}
function chProgress(ch, dh) {
  const t = ch.type;
  const v = t === 'games' ? Object.keys(dh).filter(k => k.startsWith('g_')).length : Number(dh[t] || 0);
  return Math.min(v, ch.target);
}
function met(c, s) {
  switch (c.type) {
    case 'plays': return s.plays >= c.n;
    case 'games_all': return s.gamesAll;
    case 'pbs': return s.pbs >= c.n;
    case 'streak': return s.streak >= c.n;
    case 'lines': return s.lines >= c.n;
    case 'rank': return s.rank != null && s.rank <= c.max;
    case 'level': return s.level >= c.n;
    case 'invites': return s.invites >= c.n;
    case 'allday': return s.allday;
    case 'chdone': return s.chdone >= c.n;
    case 'shares': return s.shares >= c.n;
    case 'bscore': return s.bscore >= c.n;
    case 'bmega': return s.bmega >= c.n;
    case 'blevel': return s.blevel >= c.n;
    case 'bcombo': return s.bcombo >= c.n;
    case 'bnohold': return s.bnohold;
  }
  return false;
}
const N = v => Math.max(0, Number(v || 0) || 0);

// Everything an achievement can depend on, read from stored data only (so old players can be awarded retroactively).
async function snapshot(id, extra) {
  extra = extra || {};
  const d = day(), { sk, ak } = keys(id);
  const cmds = [['HGETALL', sk], ['HGETALL', ak], ['HGETALL', dayKey(id, d)], ['ZSCORE', 'lb:blocks', id]];
  const tg = id.startsWith('tg:');
  if (tg) cmds.push(['HGET', 'refcounts', id.slice(3)]);
  const r = await redis(cmds);
  const st = obj(r[0]), have = obj(r[1]), dh = obj(r[2]);
  const xp = N(st.xp);
  const last = st.last, cur = last === d || last === day(Date.now() - 864e5) ? N(st.streak) : 0;
  const s = {
    plays: N(st.plays), pbs: N(st.pbs), lines: N(st.lines), xp,
    streak: Math.max(cur, N(st.beststreak), N(extra.streak)),
    level: levelInfo(xp).n,
    invites: tg ? N(r[4]) : 0,
    allday: C.GAMES.every(g => dh['g_' + g]) || st.allday === '1',
    chdone: N(st.chdone), shares: N(st.shares),
    bscore: Math.max(N(r[3]), N(extra.bscore)),
    bmega: N(st.bmega), blevel: N(st.blevel), bcombo: N(st.bcombo), bnohold: st.bnohold === '1',
    gamesAll: C.GAMES.every(g => N(st['g:' + g]) > 0),
    rank: extra.rank != null ? extra.rank : null,
  };
  return { s, have, st };
}

// Awards every achievement the player now qualifies for, once each (HSETNX decides races). Adds their XP.
// Never removes or rewrites an achievement. Returns { gained, achievements, xp }.
async function grant(id, extra) {
  const { sk, ak, lk } = keys(id);
  let gained = 0; const got = [];
  for (let pass = 0; pass < 3; pass++) {   // achievement XP can raise the level, which can unlock a level achievement
    const { s, have } = await snapshot(id, extra);
    const cands = C.ACHIEVEMENTS.filter(a => !have[a.id] && met(a.cond, s));
    if (!cands.length) break;
    const w = await redis(cands.map(a => ['HSETNX', ak, a.id, String(Date.now())]));
    const won = cands.filter((a, i) => w[i] === 1);
    if (!won.length) break;
    const add = won.reduce((t, a) => t + a.xp, 0), ts = Date.now();
    await redis([['HINCRBY', sk, 'xp', String(add)], ['ZINCRBY', 'p:xp', String(add), id],
      ...won.map(a => ['LPUSH', lk, JSON.stringify({ ts, amt: a.xp, type: 'achievement', ref: a.id, label: a.name })]), ['LTRIM', lk, '0', '199']]);
    gained += add; got.push(...won);
    if (extra) extra.rank = extra.rank;   // rank stays as given
  }
  const [xp] = await redis([['HGET', sk, 'xp']]);
  return { gained, achievements: got.map(a => ({ id: a.id, name: a.name, icon: a.icon, xp: a.xp })), xp: N(xp) };
}

// ev: { game, sid, pts, pb, rank, lines?, blocks?: { level, mega, combo, holds } }
async function award(who, ev) {
  if (!enabled()) return null;
  const id = who.id, d = day(), sid = String(ev.sid || '');
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(sid) || !C.GAMES.includes(ev.game)) return null;
  const [fresh] = await redis([['SET', 'p:seen:' + id + ':' + sid, '1', 'EX', '172800', 'NX']]);   // the same run can never pay twice
  if (fresh !== 'OK') return null;
  const { sk, ak, lk } = keys(id), dk = dayKey(id, d), ck = chKey(id, d);
  const A = [['HINCRBY', sk, 'plays', '1'], ['HINCRBY', sk, 'g:' + ev.game, '1']];
  const ln = Math.max(0, Math.min(3000, Math.round(Number(ev.lines)) || 0));
  if (ev.pb) A.push(['HINCRBY', sk, 'pbs', '1']);
  if (ln) A.push(['HINCRBY', sk, 'lines', String(ln)], ['HINCRBY', dk, 'lines', String(ln)]);
  const b = ev.game === 'blocks' ? ev.blocks : null;
  if (b) {   // optional Block Drop details (newer game versions only). Each is already checked by the score API.
    if (b.mega > 0) A.push(['HINCRBY', sk, 'bmega', String(b.mega)], ['HINCRBY', dk, 'bmega', String(b.mega)]);
    if (b.holds === 0 && ln >= 10) A.push(['HSET', sk, 'bnohold', '1'], ['HINCRBY', dk, 'bnohold', '1']);
  }
  A.push(['HINCRBY', dk, 'plays', '1'], ['HINCRBY', dk, 'pbs', ev.pb ? '1' : '0'], ['HINCRBY', dk, 'score', String(Math.max(0, Math.round(ev.pts) || 0))],
    ['HSETNX', dk, 'g_' + ev.game, '1'], ['EXPIRE', dk, '259200'], ['HGETALL', sk], ['HGETALL', dk], ['HGETALL', ak], ['HGETALL', ck]);
  const r = await redis(A), n = r.length;
  const newFlag = r[n - 6], st = obj(r[n - 4]), dh = obj(r[n - 3]), done = obj(r[n - 1]);
  const before = N(st.xp);

  const aw = [];
  if (Number(dh.plays) <= C.CAPS.session) aw.push({ type: 'session', amt: C.XP.session, label: ev.game === 'blocks' ? 'Run finished' : 'Level cleared' });
  if (ev.pb && Number(dh.pbs) <= C.CAPS.pb) aw.push({ type: 'pb', amt: C.XP.pb, label: 'New personal best' });
  if (newFlag === 1 && Object.keys(dh).filter(k => k.startsWith('g_')).length >= 2) aw.push({ type: 'newgame', amt: C.XP.newGame, label: 'Tried a different game' });

  let streak = N(st.streak);
  if (st.last !== d) streak = st.last === day(Date.now() - 864e5) ? streak + 1 : 1;
  const beststreak = Math.max(N(st.beststreak), streak);
  // keep the best Block Drop combo and level ever reported (read-then-write is fine: these only feed achievements)
  const mx = [];
  if (b && b.combo > N(st.bcombo)) mx.push('bcombo', String(b.combo));
  if (b && b.level > N(st.blevel)) mx.push('blevel', String(b.level));

  const cands = [];   // challenges that look completed; the HSETNX below decides who really wins a race
  todaysChallenges(d).forEach(c => { if (!done['done_' + c.id] && chProgress(c, dh) >= c.target) cands.push({ kind: 'ch', def: c, cmd: ['HSETNX', ck, 'done_' + c.id, '1'] }); });
  let won = [];
  if (cands.length) { const w = await redis(cands.map(c => c.cmd.concat([]))); won = cands.filter((c, i) => w[i] === 1); await redis([['EXPIRE', ck, '259200']]); }
  const chs = won.map(c => c.def);
  chs.forEach(c => aw.push({ type: 'challenge', ref: c.id, amt: c.xp, label: c.title }));

  const total = aw.reduce((s, a) => s + a.amt, 0), ts = Date.now();
  const W = [['HINCRBY', sk, 'xp', String(total)], ['HSET', sk, 'last', d, 'streak', String(streak), 'beststreak', String(beststreak)]];
  if (mx.length) W.push(['HSET', sk, ...mx]);
  if (b && b.level > N(dh.blevel)) W.push(['HSET', dk, 'blevel', String(b.level)]);
  if (chs.length) W.push(['HINCRBY', sk, 'chdone', String(chs.length)]);
  if (C.GAMES.every(g => dh['g_' + g])) W.push(['HSET', sk, 'allday', '1']);
  if (total) W.push(['ZINCRBY', 'p:xp', String(total), id]);
  aw.forEach(a => W.push(['LPUSH', lk, JSON.stringify({ ts, amt: a.amt, type: a.type, ref: a.ref || ev.game, label: a.label })]));
  if (aw.length) W.push(['LTRIM', lk, '0', '199']);
  const [after] = await redis(W);
  const g = await grant(id, { rank: ev.rank, streak, bscore: ev.game === 'blocks' ? Math.round(Number(ev.pts) || 0) : 0 });
  g.achievements.forEach(a => aw.push({ type: 'achievement', ref: a.id, amt: a.xp, label: a.name }));
  const xpNow = Math.max(N(after), g.xp), li = levelInfo(xpNow);
  return { gained: total + g.gained, awards: aw.map(a => ({ type: a.type, amt: a.amt, label: a.label })), xp: xpNow, level: li, leveledUp: li.n > levelInfo(before).n, streak,
    achievements: g.achievements, challenges: chs.map(c => ({ id: c.id, title: c.title, xp: c.xp })) };
}

// Retroactive check when the player opens Profile or Challenges: awards anything their stored data already qualifies for.
async function catchUp(who) {
  if (!enabled()) return null;
  try { return await grant(who.id, {}); } catch (e) { return null; }
}

// Records a shared score challenge (for the "Challenge Sent" achievement).
async function noteShare(who) {
  if (!enabled() || !who) return null;
  try { await redis([['HINCRBY', keys(who.id).sk, 'shares', '1']]); return await grant(who.id, {}); } catch (e) { return null; }
}

// Everything the Profile screen needs.
async function profile(who) {
  const id = who.id, d = day(), { sk, ak } = keys(id);
  await catchUp(who);
  const [st, ac, dh, dc, dig, snake, bonus, name, blocks] = await redis([['HGETALL', sk], ['HGETALL', ak], ['HGETALL', dayKey(id, d)], ['HGETALL', chKey(id, d)], ['ZSCORE', 'lb', id], ['ZSCORE', 'lb:snake', id], ['ZSCORE', 'lb:bonus', id], ['HGET', 'names', id], ['ZSCORE', 'lb:blocks', id]]);
  const s = obj(st), have = obj(ac), dayH = obj(dh), done = obj(dc);
  const scoreOf = { dig: Number(dig || 0), snake: Number(snake || 0), blocks: Number(blocks || 0) };
  const total = scoreOf.dig + scoreOf.snake + scoreOf.blocks + Number(bonus || 0);
  let rank = null; if (total > 0) { const [c] = await redis([['ZCOUNT', 'lb:all', '(' + total, '+inf']]); rank = Number(c) + 1; }
  const xp = Math.max(0, Number(s.xp || 0));
  const last = s.last, streak = last === d || last === day(Date.now() - 864e5) ? Number(s.streak || 0) : 0;
  return { enabled: enabled(), name: name || who.name || 'Player', xp, level: levelInfo(xp), streak, rank, total,
    games: { total: Number(s.plays || 0), pbs: Number(s.pbs || 0), by: C.GAMES.map(g => ({ id: g, plays: Number(s['g:' + g] || 0), score: scoreOf[g] || 0 })) },
    achievements: C.ACHIEVEMENTS.filter(a => !a.hidden || have[a.id]).map(a => ({ id: a.id, name: a.name, desc: a.desc, icon: a.icon, xp: a.xp, unlocked: !!have[a.id], hidden: !!a.hidden })),
    hiddenLeft: C.ACHIEVEMENTS.filter(a => a.hidden && !have[a.id]).length,
    challenges: todaysChallenges(d).map(c => ({ id: c.id, title: c.title, difficulty: c.difficulty, xp: c.xp, target: c.target, progress: chProgress(c, dayH), done: !!done['done_' + c.id] })) };
}

async function adminInfo(id) {
  const { sk, ak, lk } = keys(id);
  const [st, ac, led] = await redis([['HGETALL', sk], ['HGETALL', ak], ['LRANGE', lk, '0', '19']]);
  return { stats: obj(st), achievements: Object.keys(obj(ac)), ledger: led.map(x => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean) };
}
async function adjust(id, amt, reason) {
  const { sk, lk } = keys(id);
  await redis([['HINCRBY', sk, 'xp', String(amt)], ['ZINCRBY', 'p:xp', String(amt), id], ['LPUSH', lk, JSON.stringify({ ts: Date.now(), amt, type: 'admin', ref: 'admin', label: String(reason || 'Admin adjustment').slice(0, 80) })], ['LTRIM', lk, '0', '199']]);
}

module.exports = { enabled, award, profile, levelInfo, adminInfo, adjust, catchUp, noteShare };
