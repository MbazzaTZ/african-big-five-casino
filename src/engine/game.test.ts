import { describe, expect, it } from "vitest";
import {
  COLS,
  ROWS,
  SYMBOLS,
  evaluateBoard,
  generateBoard,
  multiplierFor,
  randomSymbol,
  type Board,
  type SymbolItem,
} from "./game";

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
  it("pays nothing when there is no run of 3", () => {
    const b = board([
      ["lion", "gold", "lion", "gold", "lion"],
      ["gold", "lion", "gold", "lion", "gold"],
      ["lion", "gold", "lion", "gold", "lion"],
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
    // diamond payout 10 x bet 100 x multiplier 1
    expect(result.total).toBe(1000);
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
    expect(evaluateBoard(b, 200).total).toBe(6 * 200 * 5);
  });

  it("pays a 4-symbol run at x2", () => {
    const b = board([
      ["gold", "gold", "gold", "gold", "silver"],
      ["silver", "buffalo", "rhino", "silver", "buffalo"],
      ["buffalo", "rhino", "silver", "buffalo", "rhino"],
    ]);
    expect(evaluateBoard(b, 100).total).toBe(8 * 100 * 2);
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
    expect(result.total).toBe(result.wins.reduce((s, w) => s + w.amount, 0));
  });

  it("never reports a run shorter than 3", () => {
    const b = board([
      ["lion", "lion", "gold", "rhino", "silver"],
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
