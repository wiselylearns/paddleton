// "Challenge a friend": prepares a Telegram inline message with a pixel score card, and serves the card image.
// POST /api/share  { game, score, lines?, level?, rank? }  -> { ok, id } (prepared message id for Telegram.WebApp.shareMessage), or { ok:false } to use the fallback share.
// GET  /api/share?card=1&game=blocks&score=12400&...       -> the pixel score card as a PNG (Telegram fetches it when the message is sent).
// Also handles the streak reminder setting: POST { action: 'reminders', on: true|false } and GET ?reminders=1.
const { redis, hasRedis, telegramUser, tg, allow, ipOf, logError } = require('./_lib');
const Progress = require('./_progress/engine');
const { scoreCard } = require('./_png');

const BOT = 'PaddletongameBot';
const TITLES = { dig: 'Dig Breaker', snake: 'Snake', blocks: 'Block Drop', all: 'Paddleton' };
const int = (v, max) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= max ? n : 0; };
const cleanName = n => String(n || '').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);

function identify(req) {
  const t = telegramUser(req.headers['x-init-data']);
  if (t) return t;
  const gid = String(req.headers['x-guest-id'] || '');
  return /^[a-z0-9]{8,40}$/i.test(gid) ? { id: 'g:' + gid, name: 'Player' } : null;
}
function cardQuery(o) {
  const q = new URLSearchParams({ card: '1', game: o.game, score: String(o.score) });
  if (o.lines) q.set('lines', String(o.lines));
  if (o.level) q.set('level', String(o.level));
  if (o.rank) q.set('rank', String(o.rank));
  if (o.name) q.set('name', o.name);
  return q.toString();
}
function readCard(q) {
  const game = TITLES[q.game] ? q.game : 'all';
  return { game, score: int(q.score, 99999999), lines: int(q.lines, 100000), level: int(q.level, 1000), rank: int(q.rank, 1000000), name: cleanName(q.name) };
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

module.exports = async (req, res) => {
  const q = req.query || {};
  try {
    if (req.method === 'GET' && q.card) {
      const png = scoreCard(readCard(q));
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800');
      return res.status(200).end(png);
    }
    res.setHeader('Cache-Control', 'no-store');
    if (!hasRedis()) return res.status(503).json({ error: 'storage is not configured' });
    const who = identify(req);
    if (!who) return res.status(401).json({ error: 'unknown player' });
    if (!(await allow('rl:share:' + ipOf(req) + ':' + Math.floor(Date.now() / 60000), 60, 120))) return res.status(429).json({ error: 'slow down' });

    if (req.method === 'GET') {
      if (q.reminders) {
        if (!who.id.startsWith('tg:')) return res.status(200).json({ available: false });
        const [off] = await redis([['SISMEMBER', 'remindoff', who.id.slice(3)]]);
        return res.status(200).json({ available: true, on: !off });
      }
      return res.status(400).json({ error: 'bad request' });
    }
    if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'method not allowed' }); }
    let body;
    try { body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); } catch (e) { return res.status(400).json({ error: 'bad request' }); }
    if (!body || typeof body !== 'object') return res.status(400).json({ error: 'bad request' });

    if (body.action === 'reminders') {
      if (!who.id.startsWith('tg:')) return res.status(200).json({ available: false });
      const id = who.id.slice(3);
      await redis([body.on ? ['SREM', 'remindoff', id] : ['SADD', 'remindoff', id]]);
      return res.status(200).json({ available: true, on: !!body.on });
    }

    // Sharing a score challenge.
    const c = readCard({ game: body.game, score: body.score, lines: body.lines, level: body.level, rank: body.rank });
    const isTg = who.id.startsWith('tg:');
    const tgId = isTg ? who.id.slice(3) : '';
    const link = tgId ? 'https://t.me/' + BOT + '?startapp=ref_' + tgId : 'https://t.me/' + BOT;
    const gameName = TITLES[c.game];
    const text = c.score > 0
      ? 'I scored ' + c.score.toLocaleString('en-US') + ' in ' + (c.game === 'all' ? 'Paddleton' : gameName) + ' on Paddleton 🕹️ Can you beat me?'
      : 'Come play ' + (c.game === 'all' ? 'Paddleton' : gameName) + ' on Paddleton 🕹️ Can you beat my score?';
    const progress = c.score > 0 ? await Progress.noteShare(who) : null;
    if (!isTg || !process.env.BOT_TOKEN) return res.status(200).json({ ok: false, link, text, progress });

    const [nm] = await redis([['HGET', 'names', who.id]]);
    const proto = req.headers['x-forwarded-proto'] || (/^(localhost|127.)/.test(req.headers.host || '') ? 'http' : 'https');
    const host = process.env.GAME_URL ? process.env.GAME_URL.replace(/\/$/, '') : proto + '://' + req.headers.host;
    const photo = host + '/api/share?' + cardQuery(Object.assign({}, c, { name: cleanName(nm || who.first || '') }));
    const result = {
      type: 'photo', id: 'sc' + Date.now().toString(36), photo_url: photo, thumbnail_url: photo,
      title: 'Paddleton score', description: text,
      caption: esc(text) + '\n\nPlay: ' + link,
      reply_markup: { inline_keyboard: [[{ text: '🎮 Play Paddleton', url: link }]] },
    };
    const r = await tg('savePreparedInlineMessage', { user_id: Number(tgId), result, allow_user_chats: true, allow_group_chats: true, allow_channel_chats: true });
    const pid = r.ok && r.data && r.data.result && r.data.result.id;
    if (!pid) return res.status(200).json({ ok: false, link, text, progress });
    return res.status(200).json({ ok: true, id: pid, link, text, progress });
  } catch (e) { await logError('share', e); if (!res.headersSent) return res.status(500).json({ error: 'share error' }); res.end(); }
};
