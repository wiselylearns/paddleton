// Everything tunable about progression lives here. Add a game, level, achievement or challenge by editing this file only.
const num = (k, d) => (Number(process.env[k]) > 0 ? Number(process.env[k]) : d);

const GAMES = ['dig', 'snake', 'blocks'];                       // add new game ids here ("play every game" and "different game" use this)

const XP = {                                          // XP per activity (override with env vars if you like)
  session: num('XP_SESSION', 10),                     // a validated level clear
  pb: num('XP_PB', 20),                               // beat your own best on a level you cleared before
  newGame: num('XP_NEWGAME', 15),                     // first time today you play a different game
};
const CAPS = { session: num('CAP_SESSION', 10), pb: num('CAP_PB', 5) };   // max paid awards per player per day (anti-farming)

const LEVELS = [                                      // cumulative XP needed. Append more rows any time.
  { n: 1, name: 'Newcomer', xp: 0 }, { n: 2, name: 'Explorer', xp: 100 }, { n: 3, name: 'Regular', xp: 250 },
  { n: 4, name: 'Competitor', xp: 500 }, { n: 5, name: 'Veteran', xp: 1000 }, { n: 6, name: 'Elite', xp: 2000 },
];
const BEYOND = num('LEVEL_BEYOND', 1500);             // past the table, every further level costs this much and is called "Legend N"

// cond types: plays {n} | games_all | pbs {n} | streak {n} | rank {max} | lines {n} (Block Drop lines, all time)
//   level {n} (player level from XP) | invites {n} (friends who joined through your link and played) | allday (all three games in one day)
//   chdone {n} (daily challenges completed, counted from this update on) | shares {n} (score challenges shared)
//   bscore {n} (best Block Drop run) | bmega {n} (4-line MEGA CLEARs, all time) | blevel {n} (highest Block Drop level reached)
//   bcombo {n} (longest Block Drop combo) | bnohold (a Block Drop run of 10+ lines without using Hold)
// The first seven achievements are the original ones and are unchanged.
const ACHIEVEMENTS = [
  { id: 'first_steps', name: 'First Steps', desc: 'Complete your first game.', icon: '★', xp: 50, cond: { type: 'plays', n: 1 } },
  { id: 'explorer', name: 'Explorer', desc: 'Play every game on Paddleton.', icon: '◆', xp: 50, cond: { type: 'games_all' } },
  { id: 'record_breaker', name: 'Record Breaker', desc: 'Beat your personal best on a level.', icon: '▲', xp: 50, cond: { type: 'pbs', n: 1 } },
  { id: 'dedicated', name: 'Dedicated', desc: 'Play on three days in a row.', icon: '●', xp: 50, cond: { type: 'streak', n: 3 } },
  { id: 'competitor', name: 'Competitor', desc: 'Reach the top 50 on a game leaderboard.', icon: '♛', xp: 50, cond: { type: 'rank', max: num('ACH_RANK', 50) } },
  { id: 'line_cleaner', name: 'Line Cleaner', desc: 'Clear 100 lines in Block Drop.', icon: '▤', xp: 50, cond: { type: 'lines', n: 100 } },
  { id: 'marathon', name: 'Marathon', desc: 'Complete 50 games.', icon: '✦', xp: 50, hidden: true, cond: { type: 'plays', n: 50 } },
  // ---- new hub-wide achievements ----
  { id: 'regular_player', name: 'Regular Player', desc: 'Complete 10 games.', icon: '✚', xp: 30, cond: { type: 'plays', n: 10 } },
  { id: 'centurion', name: 'Centurion', desc: 'Complete 100 games.', icon: '❖', xp: 100, cond: { type: 'plays', n: 100 } },
  { id: 'veteran_player', name: 'Arcade Veteran', desc: 'Complete 250 games.', icon: '✪', xp: 150, cond: { type: 'plays', n: 250 } },
  { id: 'pb_hunter', name: 'PB Hunter', desc: 'Beat your personal best 10 times.', icon: '➹', xp: 50, cond: { type: 'pbs', n: 10 } },
  { id: 'week_streak', name: 'Week Streak', desc: 'Play on 7 days in a row.', icon: '☀', xp: 70, cond: { type: 'streak', n: 7 } },
  { id: 'fortnight', name: 'Fortnight', desc: 'Play on 14 days in a row.', icon: '☾', xp: 100, cond: { type: 'streak', n: 14 } },
  { id: 'monthly', name: 'Monthly Master', desc: 'Play on 30 days in a row.', icon: '✹', xp: 200, cond: { type: 'streak', n: 30 } },
  { id: 'level_3', name: 'Getting Good', desc: 'Reach player level 3.', icon: '▲', xp: 30, cond: { type: 'level', n: 3 } },
  { id: 'level_5', name: 'Veteran Rank', desc: 'Reach player level 5.', icon: '♜', xp: 60, cond: { type: 'level', n: 5 } },
  { id: 'level_6', name: 'Elite Rank', desc: 'Reach player level 6.', icon: '♚', xp: 100, cond: { type: 'level', n: 6 } },
  { id: 'inviter', name: 'Friendly Face', desc: 'Bring 1 friend to Paddleton.', icon: '☺', xp: 40, cond: { type: 'invites', n: 1 } },
  { id: 'inviter_5', name: 'Crew Builder', desc: 'Bring 5 friends to Paddleton.', icon: '☻', xp: 100, cond: { type: 'invites', n: 5 } },
  { id: 'inviter_10', name: 'Arcade Host', desc: 'Bring 10 friends to Paddleton.', icon: '⚑', xp: 150, cond: { type: 'invites', n: 10 } },
  { id: 'triple_play', name: 'Triple Play', desc: 'Play all three games in one day.', icon: '◈', xp: 50, cond: { type: 'allday' } },
  { id: 'challenge_5', name: 'Challenge Seeker', desc: 'Complete 5 daily challenges.', icon: '◎', xp: 40, cond: { type: 'chdone', n: 5 } },
  { id: 'challenge_25', name: 'Challenge Champ', desc: 'Complete 25 daily challenges.', icon: '◉', xp: 100, cond: { type: 'chdone', n: 25 } },
  { id: 'first_share', name: 'Challenge Sent', desc: 'Challenge a friend with your score.', icon: '➤', xp: 30, cond: { type: 'shares', n: 1 } },
  // ---- new Block Drop achievements ----
  { id: 'bd_first_line', name: 'First Line', desc: 'Clear your first line in Block Drop.', icon: '▬', xp: 20, cond: { type: 'lines', n: 1 } },
  { id: 'bd_mega', name: 'Mega Clear', desc: 'Clear 4 lines at once in Block Drop.', icon: '▥', xp: 50, cond: { type: 'bmega', n: 1 } },
  { id: 'bd_mega_10', name: 'Mega Master', desc: 'Land 10 MEGA CLEARs in Block Drop.', icon: '▦', xp: 100, cond: { type: 'bmega', n: 10 } },
  { id: 'bd_lines_500', name: 'Line Legend', desc: 'Clear 500 lines in Block Drop.', icon: '▧', xp: 100, cond: { type: 'lines', n: 500 } },
  { id: 'bd_level_5', name: 'Speed Up', desc: 'Reach level 5 in a Block Drop run.', icon: '↑', xp: 40, cond: { type: 'blevel', n: 5 } },
  { id: 'bd_level_10', name: 'Full Speed', desc: 'Reach level 10 in a Block Drop run.', icon: '⇑', xp: 80, cond: { type: 'blevel', n: 10 } },
  { id: 'bd_combo_5', name: 'Combo x5', desc: 'Clear lines 5 times in a row in Block Drop.', icon: '≋', xp: 60, cond: { type: 'bcombo', n: 5 } },
  { id: 'bd_score_10k', name: 'Block Rookie', desc: 'Score 10,000 in one Block Drop run.', icon: '▪', xp: 40, cond: { type: 'bscore', n: 10000 } },
  { id: 'bd_score_50k', name: 'Block Pro', desc: 'Score 50,000 in one Block Drop run.', icon: '◼', xp: 80, cond: { type: 'bscore', n: 50000 } },
  { id: 'bd_score_100k', name: 'Block Master', desc: 'Score 100,000 in one Block Drop run.', icon: '⬛', xp: 150, cond: { type: 'bscore', n: 100000 } },
  { id: 'bd_no_hold', name: 'No Holding Back', desc: 'Clear 10 lines in a Block Drop run without using Hold.', icon: '⊘', xp: 50, hidden: true, cond: { type: 'bnohold' } },
];

// type: plays (levels cleared today) | pbs (personal bests today) | score (points earned today) | games (different games today) | lines (Block Drop lines today)
//   bmega (MEGA CLEARs today) | blevel (highest Block Drop level reached today) | bnohold (hold-free Block Drop runs of 10+ lines today)
const CHALLENGES = [
  { id: 'e_play2', difficulty: 'easy', xp: 20, title: 'Play any game twice', type: 'plays', target: 2 },
  { id: 'e_play3', difficulty: 'easy', xp: 20, title: 'Clear 3 levels', type: 'plays', target: 3 },
  { id: 'm_both', difficulty: 'medium', xp: 30, title: 'Play two different games', type: 'games', target: 2 },
  { id: 'e_lines', difficulty: 'easy', xp: 20, title: 'Clear 10 lines in Block Drop', type: 'lines', target: 10 },
  { id: 'm_lines', difficulty: 'medium', xp: 30, title: 'Clear 25 lines in Block Drop', type: 'lines', target: 25 },
  { id: 'm_score', difficulty: 'medium', xp: 30, title: 'Earn 3,000 points today', type: 'score', target: 3000 },
  { id: 'h_pb', difficulty: 'hard', xp: 40, title: 'Beat a personal best', type: 'pbs', target: 1 },
  { id: 'h_score', difficulty: 'hard', xp: 40, title: 'Earn 8,000 points today', type: 'score', target: 8000 },
  // ---- new Block Drop challenges ----
  { id: 'e_bmega', difficulty: 'easy', xp: 20, title: 'Land a MEGA CLEAR in Block Drop', type: 'bmega', target: 1 },
  { id: 'm_blevel', difficulty: 'medium', xp: 30, title: 'Reach level 4 in a Block Drop run', type: 'blevel', target: 4 },
  { id: 'h_bnohold', difficulty: 'hard', xp: 40, title: 'Clear 10 lines in Block Drop without Hold', type: 'bnohold', target: 1 },
];
// The daily pick uses each difficulty's pool size, so adding to a pool would reshuffle which challenge every past and future day gets.
// New templates are only added to the rotation from NEW_FROM (00:00 UTC) on, so earlier days keep exactly the challenges they had.
const NEW_FROM = '2027-01-04';
const LEGACY = { easy: ['e_play2', 'e_play3', 'e_lines'], medium: ['m_both', 'm_lines', 'm_score'], hard: ['h_pb', 'h_score'] };

module.exports = { GAMES, XP, CAPS, LEVELS, BEYOND, ACHIEVEMENTS, CHALLENGES, NEW_FROM, LEGACY };
