// Tiny PNG writer for the share score card. Pure JavaScript plus Node's built-in zlib, so it runs on Vercel with no native modules.
const zlib = require('zlib');
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
// rgb: Buffer of width*height*3 bytes
function encodePNG(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (width * 3 + 1)] = 0; rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// 5x7 pixel font (uppercase, digits and a few symbols). Each glyph: 7 rows of 5 bits, written as strings.
const F = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110', C: '01110 10001 10000 10000 10000 10001 01110',
  D: '11110 10001 10001 10001 10001 10001 11110', E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001', I: '01110 00100 00100 00100 00100 00100 01110',
  J: '00111 00010 00010 00010 00010 10010 01100', K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 10001 11001 10101 10011 10001 10001', O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000', Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100', U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100', W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110', 2: '01110 10001 00001 00010 00100 01000 11111',
  3: '11111 00010 00100 00010 00001 10001 01110', 4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000', 8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00010 01100', ',': '00000 00000 00000 00000 00110 00100 01000', '.': '00000 00000 00000 00000 00000 01100 01100',
  '!': '00100 00100 00100 00100 00100 00000 00100', '?': '01110 10001 00001 00010 00100 00000 00100', ':': '00000 01100 01100 00000 01100 01100 00000',
  '-': '00000 00000 00000 11111 00000 00000 00000', '#': '01010 01010 11111 01010 11111 01010 01010', ' ': '00000 00000 00000 00000 00000 00000 00000',
};
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
class Canvas {
  constructor(w, h, bg) { this.w = w; this.h = h; this.px = Buffer.alloc(w * h * 3); this.rect(0, 0, w, h, bg); }
  rect(x, y, w, h, col) { const [r, g, b] = hex(col); for (let yy = Math.max(0, y); yy < Math.min(this.h, y + h); yy++) for (let xx = Math.max(0, x); xx < Math.min(this.w, x + w); xx++) { const i = (yy * this.w + xx) * 3; this.px[i] = r; this.px[i + 1] = g; this.px[i + 2] = b; } }
  textWidth(t, s) { return t.length ? (t.length * 6 - 1) * s : 0; }
  text(t, x, y, s, col) {
    t = String(t).toUpperCase();
    for (const ch of t) { const g = (F[ch] || F[' ']).split(' '); g.forEach((row, ry) => [...row].forEach((v, rx) => { if (v === '1') this.rect(x + rx * s, y + ry * s, s, s, col); })); x += 6 * s; }
  }
  center(t, y, s, col) { this.text(t, Math.round((this.w - this.textWidth(String(t).toUpperCase(), s)) / 2), y, s, col); }
  png() { return encodePNG(this.w, this.h, this.px); }
}
// A pixel block with a lighter top edge and darker bottom edge, like the Block Drop tiles.
function block(c, x, y, s, col, light, dark) { c.rect(x, y, s, s, col); c.rect(x, y, s, Math.max(1, s / 6), light); c.rect(x, y + s - Math.max(1, s / 6), s, Math.max(1, s / 6), dark); c.rect(x + s - 1, y, 1, s, '#171923'); c.rect(x, y + s - 1, s, 1, '#171923'); }

const GAMES = {
  dig: { title: 'DIG BREAKER', col: '#B8F36B', light: '#d6f9a4', dark: '#7fb43f' },
  snake: { title: 'SNAKE', col: '#FFB45E', light: '#ffd3a0', dark: '#c47f33' },
  blocks: { title: 'BLOCK DROP', col: '#8B7CFF', light: '#b3aaff', dark: '#5d50c9' },
  all: { title: 'PADDLETON', col: '#B8F36B', light: '#d6f9a4', dark: '#7fb43f' },
};
const fmt = n => Number(n || 0).toLocaleString('en-US');

// 1200x630 card (Telegram shows it wide in chats).
function scoreCard(o) {
  const g = GAMES[o.game] || GAMES.all, W = 1200, H = 630, c = new Canvas(W, H, '#171923');
  // pixel border
  c.rect(0, 0, W, 12, '#353A4D'); c.rect(0, H - 12, W, 12, '#353A4D'); c.rect(0, 0, 12, H, '#353A4D'); c.rect(W - 12, 0, 12, H, '#353A4D');
  // decorative block stacks on both sides
  const stacks = [[1, 3, 2], [2, 4, 1]];
  stacks.forEach((st, side) => st.forEach((hgt, i) => { for (let k = 0; k < hgt; k++) { const s = 44, x = side ? W - 60 - (i + 1) * s : 60 + i * s; block(c, x, H - 70 - (k + 1) * s, s, g.col, g.light, g.dark); } }));
  c.center('PADDLETON', 60, 8, '#B8F36B');
  c.center(o.game === 'all' ? 'PIXEL ARCADE' : g.title, 140, 7, g.col);
  const score = fmt(o.score);
  let s = 26; while (c.textWidth(score, s) > 900 && s > 8) s--;
  c.center(score, 215, s, '#FFFFFF');
  c.center('POINTS', 215 + 7 * s + 22, 6, '#A6AABC');
  const bits = [];
  if (o.lines) bits.push(fmt(o.lines) + (o.lines === 1 ? ' LINE' : ' LINES'));
  if (o.level) bits.push('LEVEL ' + o.level);
  if (o.rank) bits.push('RANK #' + o.rank);
  if (bits.length) c.center(bits.join('   '), 480, 5, '#FFB45E');
  if (o.name) c.center(String(o.name).slice(0, 20), 530, 5, '#A6AABC');
  c.center('CAN YOU BEAT ME?', 575, 5, '#8B7CFF');
  return c.png();
}
module.exports = { encodePNG, scoreCard, Canvas };
