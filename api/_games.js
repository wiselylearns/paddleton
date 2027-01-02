// The game registry. The home screen is built from this list (GET /api/games), so adding a game means adding an entry here,
// a board in _lib.js BOARD, the game's client code and one view. No home-screen code changes.
// logo: path to the game's square logo (shown on the home screen). icon: fallback pixel picture used when there is no logo. a = main colour, d = second colour, w = white, . = empty.
const FEATURED = { id: 'blocks', badge: 'NEW' };   // the one setting: which game is the hero on the home screen, and its badge ('' for the default "Featured")
const GAMES = [
  { id: 'dig', title: 'Dig Breaker', logo: 'games/dig/logo.png', tagline: 'Carve craters, catch power-ups.',
    description: 'A brick breaker where your ball digs through the terrain. Clear 50 levels across 10 worlds, collect power-ups and earn up to three stars per level.',
    meta: '50 levels · 10 worlds', art: { from: '#B8F36B', to: '#8B7CFF', icon: ['aaa.aaa.aaa.', 'aaa.aaa.aaa.', '............', '.....ww.....', '.....ww.....', '............', '............', '............', '...dddddd...', '...dddddd...'] } },
  { id: 'snake', title: 'Snake', logo: 'games/snake/logo.png', tagline: 'The Nokia classic, with gates.',
    description: 'Guide the snake, eat to grow and slip through wrap-around gates. 20 levels across 4 worlds, with Easy, Normal and Hard speeds.',
    meta: '20 levels · 4 worlds', art: { from: '#FFB45E', to: '#B8F36B', icon: ['............', '..aaaaaaaa..', '..a.........', '..a.........', '..aaaaaaaa..', '.........a..', '.........a.w', '..dddddddd..'] } },
  { id: 'blocks', title: 'Block Drop', logo: 'games/blocks/logo.png', tagline: 'Stack, clear, survive the speed-up.',
    description: 'Falling pieces, one endless run. Slide and rotate them into full lines, hold a piece for later and watch the speed climb every 10 lines. Your best run counts on the leaderboard.',
    meta: 'Endless · best run', art: { from: '#8B7CFF', to: '#B8F36B', icon: ['............', '..aa........', '..aa.dd.....', '......dd....', '............', '.a..........', '.aaa..wwww..', 'dddddaaaadd.'] } },
];
// The featured game goes first and is marked; the rest keep their order.
module.exports = GAMES.map(g => g.id === FEATURED.id ? Object.assign({}, g, { featured: true, badge: FEATURED.badge || '' }) : g).sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
