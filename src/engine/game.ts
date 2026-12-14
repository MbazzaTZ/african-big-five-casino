export const ROWS = 3;
export const COLS = 5;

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
  direction: "Horizontal" | "Vertical";
  cells: string[];
  amount: number;
  name: string;
  count: number;
}

export interface Evaluation {
  wins: Win[];
  combo: boolean;
  total: number;
  winningCells: string[];
}

type Rng = () => number;

/** Weighted random symbol. Weights sum to 100. */
export function randomSymbol(rng: Rng = Math.random): SymbolItem {
  let roll = rng() * 100;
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
  if (count >= 5) return 5;
  if (count === 4) return 2;
  return 1;
}

export function evaluateBoard(board: Board, bet: number): Evaluation {
  const wins: Win[] = [];

  function scan(cells: [number, number][], direction: Win["direction"]) {
    let start = 0;

    while (start < cells.length) {
      const [r, c] = cells[start];
      const symbol = board[r][c];
      let end = start + 1;

      while (end < cells.length) {
        const [nr, nc] = cells[end];
        if (board[nr][nc].id !== symbol.id) break;
        end++;
      }

      const count = end - start;

      if (count >= 3) {
        wins.push({
          direction,
          cells: cells.slice(start, end).map(([a, b]) => `${a}-${b}`),
          amount: bet * symbol.payout * multiplierFor(count),
          name: symbol.name,
          count,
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

  const combo =
    wins.some(w => w.direction === "Horizontal") &&
    wins.some(w => w.direction === "Vertical");

  const total = wins.reduce((sum, w) => sum + w.amount, 0);

  return {
    wins,
    combo,
    total,
    winningCells: [...new Set(wins.flatMap(w => w.cells))],
  };
}
