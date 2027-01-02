/* Block Drop scoring: the ONE place every scoring number lives. The game (browser) and the score check (server, api/scores.js) both load this file.
   Change a number here and both sides follow. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(); else root.BlocksScoring = make();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const CONFIG = {
    lines: [0, 120, 320, 550, 900],   // points for clearing 1, 2, 3, 4 lines at once, multiplied by the level
    soft: 1,                          // points per row of soft drop
    hard: 2,                          // points per row of hard drop
    combo: 50,                        // bonus = combo * combo count * level, for clears in a row (the 2nd clear in a row counts 1, the 3rd counts 2, ...)
    comboCap: 5,                      // the combo count stops growing at this number
    megaChain: 1.5,                   // multiplier on the line points of a 4-line clear that follows another 4-line clear (other clears in between break the chain)
    linesPerLevel: 10,
    rows: 20,
  };
  const levelOf = lines => 1 + Math.floor(lines / CONFIG.linesPerLevel);
  // n lines cleared at `level`; `combo` = clears in a row before this one; `chain` = the last clear was a 4-line clear
  function clearScore(n, level, combo, chain) {
    let base = CONFIG.lines[n] * level; if (n === 4 && chain) base = Math.round(base * CONFIG.megaChain);
    const cc = Math.min(combo, CONFIG.comboCap);
    return base + (cc > 0 ? CONFIG.combo * cc * level : 0);
  }
  // The most any honest run with this many lines and pieces could have scored (used by the server).
  function maxScore(lines, pieces) {
    const lvl = levelOf(lines); let per = 0;
    for (let n = 1; n <= 4; n++) per = Math.max(per, CONFIG.lines[n] / n * (n === 4 ? CONFIG.megaChain : 1));
    const e = Math.min(lines, pieces), k = Math.max(0, e - 1), cap = CONFIG.comboCap;   // k clears that can carry a combo bonus, each counting at most `cap`
    const comboSum = k <= cap ? k * (k + 1) / 2 : cap * (cap + 1) / 2 + cap * (k - cap);
    return Math.ceil(lvl * (per * lines + CONFIG.combo * comboSum) + pieces * CONFIG.rows * Math.max(CONFIG.soft, CONFIG.hard) + 100);
  }
  return { CONFIG, levelOf, clearScore, maxScore };
});
