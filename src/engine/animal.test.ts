import { describe, expect, it } from "vitest";
import {
  ANIMALS,
  FREE_SPIN_AWARD,
  MAX_SELECTIONS,
  WHEEL,
  WHEEL_SIZE,
  animalPayout,
  animalReturnRange,
  animalStake,
  expectedAnimalReturn,
  normalizeSelections,
  spinAnimalWheel,
  type AnimalId,
} from "./animal";

const constant = (value: number) => () => value;
/** An RNG value that lands on the first segment of the given symbol. */
const landOn = (id: AnimalId) => constant((WHEEL.indexOf(id) + 0.5) / WHEEL_SIZE);
const paying = ANIMALS.filter(animal => animal.multiplier > 0);

describe("Animal Spin engine", () => {
  it("builds a 30-segment wheel whose odds match the segment counts", () => {
    expect(WHEEL_SIZE).toBe(30);
    expect(WHEEL).toHaveLength(30);
    for (const animal of ANIMALS) {
      expect(WHEEL.filter(id => id === animal.id)).toHaveLength(animal.segments);
    }
  });

  it("maps the RNG onto the landed segment deterministically", () => {
    expect(spinAnimalWheel(["elephant"], 100, constant(0))).toMatchObject({ segment: 0, winner: WHEEL[0] });
    expect(spinAnimalWheel(["lion"], 100, constant(0.999999))).toMatchObject({ segment: 29, winner: WHEEL[29] });
    expect(spinAnimalWheel(["lion"], 100, landOn("lion"))).toMatchObject({ winner: "lion", win: true });
  });

  it("pays the landed symbol's multiplier on a win and nothing on a loss", () => {
    expect(spinAnimalWheel(["lion"], 100, landOn("lion"))).toMatchObject({ stake: 100, payout: 1380, win: true });
    expect(spinAnimalWheel(["lion"], 100, landOn("buffalo"))).toMatchObject({ stake: 100, payout: 0, win: false });
  });

  it("charges one bet per selected symbol and pays only the winner", () => {
    const outcome = spinAnimalWheel(["lion", "rhino", "buffalo"], 200, landOn("lion"));
    expect(outcome).toMatchObject({ winner: "lion", stake: 600, payout: 2760, win: true });
    expect(spinAnimalWheel(["rhino", "buffalo"], 200, landOn("lion"))).toMatchObject({ stake: 400, payout: 0, win: false });
  });

  it("awards free spins and no credits when Free lands on a selection", () => {
    expect(spinAnimalWheel(["free"], 100, landOn("free"))).toMatchObject({
      winner: "free",
      win: true,
      payout: 0,
      freeSpins: FREE_SPIN_AWARD,
      stake: 100,
    });
    expect(spinAnimalWheel(["lion"], 100, landOn("free"))).toMatchObject({ win: false, freeSpins: 0 });
    expect(spinAnimalWheel(["lion"], 100, landOn("lion"))).toMatchObject({ freeSpins: 0 });
  });

  it("calculates stakes for every selection size", () => {
    expect(animalStake(["lion"], 100)).toBe(100);
    expect(animalStake(["lion", "elephant", "leopard", "rhino", "buffalo"], 500)).toBe(2500);
  });

  it("returns each paying symbol's expected return near the 92% target", () => {
    for (const animal of paying) {
      expect(expectedAnimalReturn([animal.id])).toBeCloseTo(0.92, 1);
    }
    expect(expectedAnimalReturn(["free"])).toBe(0);
    for (let count = 1; count <= MAX_SELECTIONS; count++) {
      const { min, max } = animalReturnRange(count);
      expect(min).toBeGreaterThan(0.915);
      expect(max).toBeLessThan(0.925);
    }
  });

  it("returns the payout for each symbol at a given bet", () => {
    expect(animalPayout("lion", 100)).toBe(1380);
    expect(animalPayout("elephant", 100)).toBe(920);
    expect(animalPayout("leopard", 100)).toBe(690);
    expect(animalPayout("rhino", 100)).toBe(552);
    expect(animalPayout("buffalo", 100)).toBe(460);
    expect(animalPayout("diamond", 100)).toBe(2760);
    expect(animalPayout("gold", 100)).toBe(1380);
    expect(animalPayout("silver", 100)).toBe(920);
    expect(animalPayout("free", 100)).toBe(0);
  });

  it("rejects invalid selections and bets", () => {
    expect(() => normalizeSelections([])).toThrow(RangeError);
    expect(() => normalizeSelections(["lion", "lion"])).toThrow(RangeError);
    expect(() => normalizeSelections(["dragon"])).toThrow(TypeError);
    expect(() => normalizeSelections(["lion", "elephant", "leopard", "rhino", "buffalo", "diamond"])).toThrow(RangeError);
    expect(() => spinAnimalWheel(["lion"], 0, constant(0))).toThrow(RangeError);
    expect(() => spinAnimalWheel(["lion"], 1.5, constant(0))).toThrow(RangeError);
    expect(() => spinAnimalWheel(["lion"], 100, constant(1))).toThrow(RangeError);
    expect(() => spinAnimalWheel(["lion"], 100, constant(NaN))).toThrow(RangeError);
  });

  it("keeps selections in wheel order regardless of click order", () => {
    expect(normalizeSelections(["buffalo", "lion", "rhino"])).toEqual(["lion", "rhino", "buffalo"]);
  });
});
