import { describe, expect, it } from "vitest";
import {
  ANIMALS,
  WHEEL,
  WHEEL_SIZE,
  animalPayout,
  animalReturnRange,
  animalStake,
  expectedAnimalReturn,
  normalizeSelections,
  spinAnimalWheel,
} from "./animal";

const constant = (value: number) => () => value;

describe("Animal Spin engine", () => {
  it("builds a 20-segment wheel whose odds match the segment counts", () => {
    expect(WHEEL_SIZE).toBe(20);
    expect(WHEEL).toHaveLength(20);
    for (const animal of ANIMALS) {
      expect(WHEEL.filter(id => id === animal.id)).toHaveLength(animal.segments);
    }
  });

  it("maps the RNG onto the landed segment deterministically", () => {
    expect(spinAnimalWheel(["lion"], 100, constant(0))).toMatchObject({ segment: 0, winner: "lion", win: true });
    expect(spinAnimalWheel(["lion"], 100, constant(0.999999))).toMatchObject({ segment: 19, winner: "buffalo", win: false });
    // A value just above the lion's two segments lands on Tembo.
    expect(spinAnimalWheel(["elephant"], 100, constant(2 / 20))).toMatchObject({ winner: "elephant", win: true });
  });

  it("pays the landed animal's multiplier on a win and nothing on a loss", () => {
    expect(spinAnimalWheel(["lion"], 100, constant(0))).toMatchObject({ stake: 100, payout: 920, win: true });
    expect(spinAnimalWheel(["buffalo"], 100, constant(0))).toMatchObject({ stake: 100, payout: 0, win: false });
  });

  it("charges one bet per selected animal and pays only the winner", () => {
    const outcome = spinAnimalWheel(["lion", "rhino", "buffalo"], 200, constant(0));
    expect(outcome).toMatchObject({ winner: "lion", stake: 600, payout: 1840, win: true });
    expect(spinAnimalWheel(["rhino", "buffalo"], 200, constant(0))).toMatchObject({ stake: 400, payout: 0, win: false });
  });

  it("calculates stakes for every selection size", () => {
    expect(animalStake(["lion"], 100)).toBe(100);
    expect(animalStake(["lion", "elephant", "leopard", "rhino", "buffalo"], 500)).toBe(2500);
  });

  it("returns each selection's expected return near the 92% target", () => {
    for (const animal of ANIMALS) {
      expect(expectedAnimalReturn([animal.id])).toBeCloseTo(0.92, 1);
    }
    for (let count = 1; count <= ANIMALS.length; count++) {
      const { min, max } = animalReturnRange(count);
      expect(min).toBeGreaterThan(0.915);
      expect(max).toBeLessThan(0.925);
    }
  });

  it("returns the payout for each animal at a given bet", () => {
    expect(animalPayout("lion", 100)).toBe(920);
    expect(animalPayout("elephant", 100)).toBe(613);
    expect(animalPayout("leopard", 100)).toBe(460);
    expect(animalPayout("rhino", 100)).toBe(368);
    expect(animalPayout("buffalo", 100)).toBe(307);
  });

  it("rejects invalid selections and bets", () => {
    expect(() => normalizeSelections([])).toThrow(RangeError);
    expect(() => normalizeSelections(["lion", "lion"])).toThrow(RangeError);
    expect(() => normalizeSelections(["dragon"])).toThrow(TypeError);
    expect(() => normalizeSelections(["lion", "elephant", "leopard", "rhino", "buffalo", "lion"])).toThrow(RangeError);
    expect(() => spinAnimalWheel(["lion"], 0, constant(0))).toThrow(RangeError);
    expect(() => spinAnimalWheel(["lion"], 1.5, constant(0))).toThrow(RangeError);
    expect(() => spinAnimalWheel(["lion"], 100, constant(1))).toThrow(RangeError);
    expect(() => spinAnimalWheel(["lion"], 100, constant(NaN))).toThrow(RangeError);
  });

  it("keeps selections in wheel order regardless of click order", () => {
    expect(normalizeSelections(["buffalo", "lion", "rhino"])).toEqual(["lion", "rhino", "buffalo"]);
  });
});
