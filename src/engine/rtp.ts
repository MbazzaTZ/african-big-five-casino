import {
  COLS,
  JACKPOT_PRIZE,
  JACKPOT_SYMBOL_ID,
  PAYOUT_SCALE,
  ROWS,
  SYMBOLS,
  evaluateBoard,
  generateBoard,
  multiplierFor,
  seededRng,
} from "./game.ts";

const DIAGONAL_COUNT = 2 * (COLS - ROWS + 1);

/**
 * Expected gross payout in credits per paid spin at the given bet, for the
 * independent-cell 3 × 5 board. The jackpot pays a fixed prize, so the return
 * depends on the bet.
 */
export function expectedRtp(bet = 100) {
  const weight = SYMBOLS.reduce((sum, symbol) => sum + symbol.weight, 0);
  const perBet = SYMBOLS.reduce((rtp, symbol) => {
    const p = symbol.weight / weight;
    const other = 1 - p;
    // A maximal triple can touch either end or sit in the middle.
    const horizontal = p ** 3 * (2 * other + other ** 2) * multiplierFor(3)
      + 2 * p ** 4 * other * multiplierFor(4)
      + p ** 5 * multiplierFor(5);
    const vertical = p ** 3 * multiplierFor(3);
    const diagonal = p ** 3 * multiplierFor(3);
    // A full diamond row pays the jackpot instead of the bet-based row payout.
    const rowPayout = symbol.id === JACKPOT_SYMBOL_ID
      ? (ROWS * (horizontal - p ** 5 * multiplierFor(5))) * symbol.payout * PAYOUT_SCALE * bet
        + ROWS * p ** 5 * JACKPOT_PRIZE
      : ROWS * horizontal * symbol.payout * PAYOUT_SCALE * bet;
    return rtp + rowPayout + symbol.payout * PAYOUT_SCALE * bet * (COLS * vertical + DIAGONAL_COUNT * diagonal);
  }, 0);
  return perBet / bet;
}

export function simulateRtp(spins: number, seed: number, bet = 100) {
  if (!Number.isSafeInteger(spins) || spins < 2 || spins > 10_000_000) {
    throw new RangeError("Use a sample size between 2 and 10,000,000 spins.");
  }
  const rng = seededRng(seed);
  let wins = 0;
  let combos = 0;
  let mean = 0;
  let squaredDeviation = 0;
  for (let i = 1; i <= spins; i++) {
    const evaluation = evaluateBoard(generateBoard(rng), bet);
    wins += Number(evaluation.total > 0);
    combos += Number(evaluation.combo);
    const delta = evaluation.total - mean;
    mean += delta / i;
    squaredDeviation += delta * (evaluation.total - mean);
  }
  const standardError = Math.sqrt(squaredDeviation / ((spins - 1) * spins));
  const margin = 1.96 * standardError;
  return {
    spins,
    seed,
    bet,
    rtp: mean / bet,
    expectedRtp: expectedRtp(bet),
    approximate95PercentInterval: [(mean - margin) / bet, (mean + margin) / bet] as [number, number],
    winRate: wins / spins,
    comboRate: combos / spins,
  };
}

/**
 * Same as simulateRtp, but each combo plays its free spins: they pay out and
 * cost nothing, and do not retrigger. Returns the return per paid spin.
 */
export function simulateRtpWithFreeSpins(spins: number, seed: number, bet = 100) {
  if (!Number.isSafeInteger(spins) || spins < 1 || spins > 10_000_000) {
    throw new RangeError("Use a sample size between 1 and 10,000,000 spins.");
  }
  const rng = seededRng(seed);
  let paid = 0;
  let freeSpinsPlayed = 0;
  for (let i = 0; i < spins; i++) {
    const evaluation = evaluateBoard(generateBoard(rng), bet);
    paid += evaluation.total;
    for (let f = 0; f < evaluation.freeSpins; f++) {
      paid += evaluateBoard(generateBoard(rng), bet).total;
      freeSpinsPlayed++;
    }
  }
  return {
    spins,
    seed,
    bet,
    freeSpinsPlayed,
    rtp: paid / (spins * bet),
  };
}
