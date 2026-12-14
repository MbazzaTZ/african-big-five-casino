import { COLS, ROWS, SYMBOLS, evaluateBoard, generateBoard, multiplierFor, seededRng } from "./game.ts";

const DIAGONAL_COUNT = 2 * (COLS - ROWS + 1);

/** Expected gross payout per credit for the current independent-cell 3 × 5 board. */
export function expectedRtp() {
  const weight = SYMBOLS.reduce((sum, symbol) => sum + symbol.weight, 0);
  return SYMBOLS.reduce((rtp, symbol) => {
    const p = symbol.weight / weight;
    const other = 1 - p;
    // A maximal triple can touch either end or sit in the middle.
    const horizontal = p ** 3 * (2 * other + other ** 2) * multiplierFor(3)
      + 2 * p ** 4 * other * multiplierFor(4)
      + p ** 5 * multiplierFor(5);
    const vertical = p ** 3 * multiplierFor(3);
    const diagonal = p ** 3 * multiplierFor(3);
    return rtp + symbol.payout * (ROWS * horizontal + COLS * vertical + DIAGONAL_COUNT * diagonal);
  }, 0);
}

export function simulateRtp(spins: number, seed: number) {
  if (!Number.isSafeInteger(spins) || spins < 2 || spins > 10_000_000) {
    throw new RangeError("Use a sample size between 2 and 10,000,000 spins.");
  }
  const rng = seededRng(seed);
  let wins = 0;
  let combos = 0;
  let mean = 0;
  let squaredDeviation = 0;
  for (let i = 1; i <= spins; i++) {
    const evaluation = evaluateBoard(generateBoard(rng), 1);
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
    rtp: mean,
    expectedRtp: expectedRtp(),
    approximate95PercentInterval: [mean - margin, mean + margin],
    winRate: wins / spins,
    comboRate: combos / spins,
  };
}
