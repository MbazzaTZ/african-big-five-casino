export const ROWS = 3;
export const COLS = 5;

/**
 * Scales every line payout from the paytable. The paytable is tuned so the
 * simulated return to players, free spins included, sits near 92%.
 */
export const PAYOUT_SCALE = 0.7;

/** Five diamonds across one row pay this fixed prize, whatever the bet. */
export const JACKPOT_PRIZE = 1_000_000;
export const JACKPOT_SYMBOL_ID = "diamond";
/** A combo (a horizontal and a vertical win on one spin) awards this many free spins. */
export const FREE_SPIN_AWARD = 5;

export const SYMBOLS = [
  { id: "lion", icon: "🦁", name: "Simba", payout: 6, weight: 12 },
  { id: "elephant", icon: "🐘", name: "Tembo", payout: 5, weight: 13 },
  { id: "leopard", icon: "🐆", name: "Chui", payout: 4, weight: 14 },
  { id: "rhino", icon: "🦏", name: "Kifaru", payout: 3, weight: 15 },
  { id: "buffalo", icon: "🦬", name: "Nyati", payout: 2, weight: 16 },
  { id: "gold", icon: "🥇", name: "Gold", payout: 8, weight: 7 },
  { id: "silver", icon: "🥈", name: "Silver", payout: 1, weight: 18 },
  { id: "diamond", icon: "💎", name: "Diamond", payout: 10, weight: 5 },
] as const;

export type SymbolItem = (typeof SYMBOLS)[number];
export type Board = SymbolItem[][];

export interface Win {
  direction: "Horizontal" | "Vertical" | "Diagonal";
  cells: string[];
  amount: number;
  name: string;
  count: number;
  jackpot?: boolean;
}

export interface Evaluation {
  wins: Win[];
  combo: boolean;
  jackpot: boolean;
  freeSpins: number;
  total: number;
  winningCells: string[];
}

export type Rng = () => number;

const SYMBOL_BY_ID = new Map<string, SymbolItem>(SYMBOLS.map(symbol => [symbol.id, symbol]));
const TOTAL_WEIGHT = SYMBOLS.reduce((sum, symbol) => sum + symbol.weight, 0);
// Horizontal rows (x5 each), vertical columns, and the 3-cell diagonals (x1 each).
const DIAGONAL_COUNT = 2 * (COLS - ROWS + 1);
const MAX_PAYOUT_MULTIPLE = (ROWS * 5 + COLS + DIAGONAL_COUNT) * Math.max(...SYMBOLS.map(symbol => symbol.payout));

/** A repeatable 32-bit generator for tests and simulations. */
export function seededRng(seed: number): Rng {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError("Seed must be an unsigned 32-bit integer.");
  }
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
}

/** Weighted random symbol. Weights sum to 100. */
export function randomSymbol(rng: Rng = Math.random): SymbolItem {
  const value = rng();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError("RNG must return a finite number in [0, 1).");
  }
  let roll = value * TOTAL_WEIGHT;
  for (const symbol of SYMBOLS) {
    roll -= symbol.weight;
    if (roll < 0) return symbol;
  }
  return SYMBOLS[SYMBOLS.length - 1];
}

export function generateBoard(rng: Rng = Math.random): Board {
  return Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => randomSymbol(rng))
  );
}

/** Pays 3 = x1, 4 = x2, 5 = x5 of the symbol's base payout. */
export function multiplierFor(count: number): number {
  if (count === 5) return 5;
  if (count === 4) return 2;
  return count === 3 ? 1 : 0;
}

/** Pay each maximal matching run once. A combo marks both directions winning, with no bonus. */
export function evaluateBoard(board: Board, bet: number): Evaluation {
  if (!Number.isSafeInteger(bet) || bet < 1 || bet > Math.floor(Number.MAX_SAFE_INTEGER / MAX_PAYOUT_MULTIPLE)) {
    throw new RangeError("Bet must be a positive whole number of credits within the supported range.");
  }
  if (!Array.isArray(board) || board.length !== ROWS) {
    throw new TypeError(`Board must have ${ROWS} rows.`);
  }
  for (const row of board) {
    if (!Array.isArray(row) || row.length !== COLS) {
      throw new TypeError(`Each board row must have ${COLS} symbols.`);
    }
    for (const cell of row) {
      if (!SYMBOL_BY_ID.has(cell?.id)) throw new TypeError("Board contains an unknown symbol.");
    }
  }

  const wins: Win[] = [];

  function scan(cells: [number, number][], direction: Win["direction"]) {
    let start = 0;

    while (start < cells.length) {
      const [r, c] = cells[start];
      // Use the paytable for amounts and labels, including boards restored from storage.
      const symbol = SYMBOL_BY_ID.get(board[r][c].id)!;
      let end = start + 1;

      while (end < cells.length) {
        const [nr, nc] = cells[end];
        if (board[nr][nc].id !== symbol.id) break;
        end++;
      }

      const count = end - start;

      const multiplier = multiplierFor(count);
      if (multiplier > 0) {
        // A full row of diamonds is the jackpot and replaces that row's normal payout.
        const jackpot = direction === "Horizontal" && count === COLS && symbol.id === JACKPOT_SYMBOL_ID;
        wins.push({
          direction,
          cells: cells.slice(start, end).map(([a, b]) => `${a}-${b}`),
          amount: jackpot ? JACKPOT_PRIZE : Math.round(bet * symbol.payout * multiplier * PAYOUT_SCALE),
          name: jackpot ? "Jackpot" : symbol.name,
          count,
          ...(jackpot ? { jackpot: true } : {}),
        });
      }

      start = end;
    }
  }

  for (let r = 0; r < ROWS; r++) {
    scan(Array.from({ length: COLS }, (_, c): [number, number] => [r, c]), "Horizontal");
  }

  for (let c = 0; c < COLS; c++) {
    scan(Array.from({ length: ROWS }, (_, r): [number, number] => [r, c]), "Vertical");
  }

  // Diagonals that span all ROWS rows: down-right from row 0 and up-right from the last row.
  for (let c = 0; c + ROWS <= COLS; c++) {
    scan(Array.from({ length: ROWS }, (_, i): [number, number] => [i, c + i]), "Diagonal");
    scan(Array.from({ length: ROWS }, (_, i): [number, number] => [ROWS - 1 - i, c + i]), "Diagonal");
  }

  const combo =
    wins.some(w => w.direction === "Horizontal") &&
    wins.some(w => w.direction === "Vertical");

  const total = wins.reduce((sum, w) => sum + w.amount, 0);

  return {
    wins,
    combo,
    jackpot: wins.some(w => w.jackpot === true),
    freeSpins: combo ? FREE_SPIN_AWARD : 0,
    total,
    winningCells: [...new Set(wins.flatMap(w => w.cells))],
  };
}
