// Streak reminders: once a day, DM players whose day streak will break at 00:00 UTC unless they play today.
// Called from api/cron.js (the existing daily Vercel cron). Safe to call more than once: each player gets at most one reminder per UTC day.
// On when PROGRESSION=on, unless STREAK_REMINDERS=off, or the admin page switches it off.
const { redis, tg, sleep, day, USERS, NAMES } = require('./_lib');

const OFF = 'remindoff';            // set of telegram ids that opted out
const CFG = 'cfg:reminders';        // 'off' when switched off from the admin page
const STATS = 'remind:stats';       // hash of totals: sent, failed, gone
const LOG = 'remind:log';           // list of recent daily runs

async function remindersOn() {
  if (process.env.PROGRESSION !== 'on') return { on: false, why: 'PROGRESSION is not on' };
  if (String(process.env.STREAK_REMINDERS || '').toLowerCase() === 'off') return { on: false, why: 'STREAK_REMINDERS=off' };
  const [v] = await redis([['GET', CFG]]);
  if (v === 'off') return { on: false, why: 'switched off in admin' };
  return { on: true, why: '' };
}

// Players who are messageable, played yesterday (UTC) but not yet today, and had a streak of 2 or more yesterday.
async function candidates(now = Date.now()) {
  const today = day(now), yesterday = day(now - 864e5);
  const [ids] = await redis([['SMEMBERS', USERS]]);
  const [off] = await redis([['SMEMBERS', OFF]]);
  const offSet = new Set(off || []);
  const out = [];
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    const r = await redis(part.map(id => ['HMGET', 'p:stats:tg:' + id, 'last', 'streak']));
    part.forEach((id, k) => {
      const [last, streak] = r[k] || [];
      if (last === yesterday && Number(streak) >= 2 && !offSet.has(id)) out.push({ id, streak: Number(streak) });
    });
  }
  return { today, list: out };
}

function hoursLeft(now = Date.now()) { const next = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1); return Math.max(1, Math.round((next - now) / 36e5)); }

async function sendReminder(p, hours, host) {
  const url = process.env.GAME_URL || 'https://' + host;
  const payload = {
    chat_id: p.id,
    text: '🔥 Your ' + p.streak + '-day streak ends in ' + hours + ' hour' + (hours === 1 ? '' : 's') + '. One quick game keeps it alive!',
    reply_markup: { inline_keyboard: [[{ text: 'Play Paddleton', web_app: { url } }], [{ text: 'Stop streak reminders', callback_data: 'remind_off' }]] },
  };
  let r = await tg('sendMessage', payload);
  if (r.status === 429) { await sleep(Math.min(5000, ((r.data.parameters && r.data.parameters.retry_after) || 1) * 1000)); r = await tg('sendMessage', payload); }
  if (r.ok) return 'sent';
  return r.status === 403 || (r.status === 400 && /chat not found|user is deactivated/i.test((r.data && r.data.description) || '')) ? 'gone' : 'failed';
}

// budgetMs: stop before the function runs out of time; the next cron call the same day continues where it stopped.
async function runReminders(host, budgetMs) {
  const state = await remindersOn();
  if (!state.on) return { skipped: state.why };
  const started = Date.now();
  const { today, list } = await candidates(started);
  const hours = hoursLeft(started);
  const t = { day: today, eligible: list.length, sent: 0, failed: 0, gone: 0, already: 0, left: 0 };
  const gone = [];
  for (let i = 0; i < list.length; i += 25) {           // 25 per second, the same pace as broadcasts
    if (budgetMs && Date.now() - started > budgetMs) { t.left = list.length - i; break; }
    const t0 = Date.now(), grp = list.slice(i, i + 25);
    const outs = await Promise.all(grp.map(async p => {
      const [first] = await redis([['SET', 'remind:sent:' + today + ':' + p.id, '1', 'EX', '172800', 'NX']]);
      if (first !== 'OK') return 'already';
      const o = await sendReminder(p, hours, host);
      if (o === 'failed') await redis([['DEL', 'remind:sent:' + today + ':' + p.id]]);   // try again on a later call today
      return o;
    }));
    outs.forEach((o, k) => { t[o]++; if (o === 'gone') gone.push(grp[k].id); });
    const wait = 1050 - (Date.now() - t0); if (wait > 0 && i + 25 < list.length) await sleep(wait);
  }
  if (gone.length) await redis(gone.flatMap(id => [['SREM', USERS, id], ['HSET', 'blocked', id, String(Date.now())]]));
  if (t.sent || t.failed || t.gone) {
    await redis([['HINCRBY', STATS, 'sent', String(t.sent)], ['HINCRBY', STATS, 'failed', String(t.failed)], ['HINCRBY', STATS, 'gone', String(t.gone)],
      ['LPUSH', LOG, JSON.stringify(Object.assign({ ts: Date.now() }, t))], ['LTRIM', LOG, '0', '29']]);
  }
  return t;
}

async function reminderInfo() {
  const state = await remindersOn();
  const [tot, log, offN] = await redis([['HGETALL', STATS], ['LRANGE', LOG, '0', '6'], ['SCARD', OFF]]);
  const o = {}; for (let i = 0; i < (tot || []).length; i += 2) o[tot[i]] = Number(tot[i + 1]);
  return { on: state.on, why: state.why, envOff: String(process.env.STREAK_REMINDERS || '').toLowerCase() === 'off', progression: process.env.PROGRESSION === 'on',
    optedOut: offN, sent: o.sent || 0, failed: o.failed || 0, gone: o.gone || 0, recent: (log || []).map(x => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean) };
}

module.exports = { runReminders, remindersOn, reminderInfo, candidates, OFF, CFG };
