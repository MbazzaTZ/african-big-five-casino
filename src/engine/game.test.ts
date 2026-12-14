import { describe, expect, it } from "vitest";
import {
  COLS,
  FREE_SPIN_AWARD,
  JACKPOT_PRIZE,
  PAYOUT_SCALE,
  ROWS,
  SYMBOLS,
  evaluateBoard,
  generateBoard,
  multiplierFor,
  randomSymbol,
  seededRng,
  type Board,
  type SymbolItem,
} from "./game";
import { expectedRtp, simulateRtp } from "./rtp";

const sym = (id: string): SymbolItem => {
  const found = SYMBOLS.find(s => s.id === id);
  if (!found) throw new Error(`unknown symbol ${id}`);
  return found;
};

/** Build a board from row strings of symbol ids, e.g. ["lion", "gold", ...]. */
function board(rows: string[][]): Board {
  return rows.map(row => row.map(sym));
}

const filler = (i: number) => ["silver", "buffalo", "rhino"][i % 3];

describe("weights and RNG", () => {
  it("symbol weights sum to 100", () => {
    expect(SYMBOLS.reduce((sum, s) => sum + s.weight, 0)).toBe(100);
  });

  it("randomSymbol maps the roll onto the weighted table", () => {
    // roll 0 -> first symbol; roll just under 100 -> last symbol
    expect(randomSymbol(() => 0).id).toBe("lion");
    expect(randomSymbol(() => 0.999999).id).toBe("diamond");
  });

  it("generateBoard returns a ROWS x COLS grid", () => {
    const b = generateBoard(() => 0.5);
    expect(b).toHaveLength(ROWS);
    b.forEach(row => expect(row).toHaveLength(COLS));
  });

  it.each([-0.1, 1, NaN, Infinity])("rejects RNG output %s", value => {
    expect(() => randomSymbol(() => value)).toThrow(RangeError);
  });

  it("generates the same sequence of boards from the same seed", () => {
    const first = seededRng(42);
    const second = seededRng(42);
    expect([generateBoard(first), generateBoard(first)]).toEqual([
      generateBoard(second), generateBoard(second),
    ]);
    expect(() => seededRng(-1)).toThrow(RangeError);
  });
});

describe("multiplierFor", () => {
  it.each([
    [3, 1],
    [4, 2],
    [5, 5],
  ])("count %i pays x%i", (count, expected) => {
    expect(multiplierFor(count)).toBe(expected);
  });
});

describe("evaluateBoard", () => {
  it.each([0, -1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER])("rejects bet %s", bet => {
    expect(() => evaluateBoard(generateBoard(), bet)).toThrow(RangeError);
  });

  it("rejects wrong dimensions, sparse rows and unknown symbols", () => {
    const full = generateBoard();
    expect(() => evaluateBoard(full.slice(1), 100)).toThrow(TypeError);
    expect(() => evaluateBoard([[], ...full.slice(1)], 100)).toThrow(TypeError);
    delete full[0][0];
    expect(() => evaluateBoard(full, 100)).toThrow(TypeError);
    full[0][0] = { id: "unknown" } as unknown as SymbolItem;
    expect(() => evaluateBoard(full, 100)).toThrow(TypeError);
  });

  it("pays the canonical table even when a restored symbol object differs", () => {
    const original = generateBoard(() => 0);
    const altered = original.map(row => row.map(symbol => ({ ...symbol, payout: 99, name: "Other" }))) as unknown as Board;
    expect(evaluateBoard(altered, 100)).toEqual(evaluateBoard(original, 100));
  });
  it("pays the jackpot for five diamonds in a row, whatever the bet", () => {
    const b = board([
      ["silver", "lion", "gold", "rhino", "buffalo"],
      ["diamond", "diamond", "diamond", "diamond", "diamond"],
      ["buffalo", "rhino", "silver", "gold", "lion"],
    ]);
    const small = evaluateBoard(b, 100);
    const large = evaluateBoard(b, 2000);
    expect(small.jackpot).toBe(true);
    expect(small.wins.find(w => w.jackpot)).toMatchObject({ name: "Jackpot", amount: JACKPOT_PRIZE, direction: "Horizontal" });
    expect(small.total).toBe(JACKPOT_PRIZE);
    expect(large.total).toBe(JACKPOT_PRIZE);
  });

  it("awards free spins only when a horizontal and a vertical win land together", () => {
    const combo = board([
      ["lion", "lion", "lion", "gold", "silver"],
      ["lion", "rhino", "silver", "buffalo", "gold"],
      ["lion", "buffalo", "rhino", "silver", "lion"],
    ]);
    expect(evaluateBoard(combo, 100)).toMatchObject({ combo: true, freeSpins: FREE_SPIN_AWARD });
    const horizontalOnly = board([
      ["lion", "lion", "lion", "gold", "silver"],
      ["silver", "rhino", "buffalo", "buffalo", "gold"],
      ["gold", "buffalo", "rhino", "silver", "lion"],
    ]);
    expect(evaluateBoard(horizontalOnly, 100)).toMatchObject({ combo: false, freeSpins: 0 });
  });

  it("pays nothing when there is no run of 3", () => {
    const b = board([
      ["leopard", "elephant", "buffalo", "elephant", "diamond"],
      ["diamond", "diamond", "silver", "rhino", "elephant"],
      ["diamond", "lion", "silver", "silver", "lion"],
    ]);
    const result = evaluateBoard(b, 100);
    expect(result.total).toBe(0);
    expect(result.wins).toHaveLength(0);
    expect(result.combo).toBe(false);
  });

  it("pays a horizontal run of 3 at base payout", () => {
    const b = board([
      ["diamond", "diamond", "diamond", "silver", "buffalo"],
      ["silver", "buffalo", "rhino", "silver", "buffalo"],
      ["buffalo", "rhino", "silver", "buffalo", "rhino"],
    ]);
    const result = evaluateBoard(b, 100);
    // diamond payout 10 x bet 100 x multiplier 1 x scale
    expect(result.total).toBe(10 * 100 * PAYOUT_SCALE);
    expect(result.wins).toHaveLength(1);
    expect(result.wins[0]).toMatchObject({ direction: "Horizontal", count: 3, name: "Diamond" });
    expect(result.winningCells).toEqual(["0-0", "0-1", "0-2"]);
  });

  it("pays a full 5-symbol row at x5", () => {
    const b = board([
      ["lion", "lion", "lion", "lion", "lion"],
      ["silver", "buffalo", "rhino", "silver", "buffalo"],
      ["buffalo", "rhino", "silver", "buffalo", "rhino"],
    ]);
    // lion payout 6 x bet 200 x 5
    expect(evaluateBoard(b, 200).total).toBe(6 * 200 * 5 * PAYOUT_SCALE);
  });

  it("pays a 4-symbol run at x2", () => {
    const b = board([
      ["gold", "gold", "gold", "gold", "silver"],
      ["silver", "buffalo", "rhino", "silver", "buffalo"],
      ["buffalo", "rhino", "silver", "buffalo", "rhino"],
    ]);
    const horizontal = evaluateBoard(b, 100).wins.find(w => w.direction === "Horizontal");
    expect(horizontal?.amount).toBe(8 * 100 * 2 * PAYOUT_SCALE);
  });

  it("pays a diagonal run of 3 in either diagonal direction", () => {
    // Down-right diagonal (0,0), (1,1), (2,2) are all diamonds.
    const downRight = board([
      ["diamond", "silver", "silver", "silver", "silver"],
      ["silver", "diamond", "silver", "silver", "silver"],
      ["silver", "silver", "diamond", "silver", "silver"],
    ]);
    expect(evaluateBoard(downRight, 100).wins.some(w => w.direction === "Diagonal" && w.count === 3)).toBe(true);
    // Up-right diagonal (2,0), (1,1), (0,2) are all diamonds.
    const upRight = board([
      ["silver", "silver", "diamond", "silver", "silver"],
      ["silver", "diamond", "silver", "silver", "silver"],
      ["diamond", "silver", "silver", "silver", "silver"],
    ]);
    expect(evaluateBoard(upRight, 100).wins.some(w => w.direction === "Diagonal" && w.count === 3)).toBe(true);
  });

  it("pays vertical runs and flags a combo when both directions win", () => {
    // Column 0 is all lions (vertical), row 0 has lions across (horizontal).
    const b = board([
      ["lion", "lion", "lion", "silver", "buffalo"],
      ["lion", "buffalo", "rhino", "silver", "buffalo"],
      ["lion", "rhino", "silver", "buffalo", "rhino"],
    ]);
    const result = evaluateBoard(b, 100);
    expect(result.combo).toBe(true);
    expect(result.wins.some(w => w.direction === "Vertical")).toBe(true);
    expect(result.wins.some(w => w.direction === "Horizontal")).toBe(true);
    expect(result.total).toBe(1200 * PAYOUT_SCALE);
    expect(result.wins).toHaveLength(2);
    expect(result.winningCells).toHaveLength(5);
  });

  it("flags a combo for disjoint wins and pays a run starting in the middle", () => {
    const b = board([
      ["silver", "lion", "lion", "lion", "gold"],
      ["buffalo", "rhino", "silver", "buffalo", "gold"],
      ["rhino", "buffalo", "rhino", "silver", "gold"],
    ]);
    expect(evaluateBoard(b, 100)).toMatchObject({ combo: true, total: Math.round(1400 * PAYOUT_SCALE) });
  });

  it("never reports a run shorter than 3", () => {
    const b = board([
      ["lion", "lion", "gold", "elephant", "silver"],
      ["silver", "buffalo", "rhino", "gold", "buffalo"],
      ["buffalo", "rhino", "silver", "buffalo", "rhino"],
    ]);
    const result = evaluateBoard(b, 100);
    expect(result.wins).toHaveLength(0);
  });

  it("scales linearly with the bet", () => {
    const b = board([
      ["diamond", "diamond", "diamond", filler(0), filler(1)],
      [filler(1), filler(2), filler(0), filler(1), filler(2)],
      [filler(2), filler(0), filler(1), filler(2), filler(0)],
    ]);
    const low = evaluateBoard(b, 100).total;
    expect(evaluateBoard(b, 1000).total).toBe(low * 10);
  });
});

describe("return to player", () => {
  it("reproduces seeded estimates near the calculated return", () => {
    const result = simulateRtp(25_000, 42);
    expect(simulateRtp(25_000, 42)).toEqual(result);
    expect(Math.abs(result.rtp - expectedRtp())).toBeLessThan(0.035);
    expect(result.approximate95PercentInterval[0]).toBeLessThan(result.rtp);
    expect(result.approximate95PercentInterval[1]).toBeGreaterThan(result.rtp);
    expect(result.comboRate).toBeLessThan(result.winRate);
  });
});
