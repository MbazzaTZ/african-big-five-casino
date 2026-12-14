import { describe, expect, it } from "vitest";
import {
  ANIMALS,
  FREE_SPIN_AWARD,
  MAX_SELECTIONS,
  MAX_STAKE,
  MIN_STAKE,
  WHEEL,
  WHEEL_SIZE,
  animalPayout,
  animalReturnRange,
  animalStake,
  expectedAnimalReturn,
  normalizeSelections,
  normalizeStakes,
  spinAnimalWheel,
  type AnimalId,
  type AnimalStake,
} from "./animal";

const constant = (value: number) => () => value;
/** An RNG value that lands on the first segment of the given symbol. */
const landOn = (id: AnimalId) => constant((WHEEL.indexOf(id) + 0.5) / WHEEL_SIZE);
/** Stakes of TZS 100 on each symbol. */
const at100 = (...ids: AnimalId[]): AnimalStake[] => ids.map(id => ({ id, amount: 100 }));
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
    expect(spinAnimalWheel(at100("elephant"), constant(0))).toMatchObject({ segment: 0, winner: WHEEL[0] });
    expect(spinAnimalWheel(at100("lion"), constant(0.999999))).toMatchObject({ segment: 29, winner: WHEEL[29] });
    expect(spinAnimalWheel(at100("lion"), landOn("lion"))).toMatchObject({ winner: "lion", win: true });
  });

  it("pays each symbol's own stake times its multiplier when it lands", () => {
    expect(spinAnimalWheel([{ id: "lion", amount: 300 }], landOn("lion"))).toMatchObject({
      stake: 300,
      winStake: 300,
      payout: 4140,
      win: true,
    });
    expect(spinAnimalWheel(at100("lion"), landOn("buffalo"))).toMatchObject({ stake: 100, payout: 0, winStake: 0, win: false });
  });

  it("charges every stake and pays only the landed symbol's stake", () => {
    const stakes: AnimalStake[] = [
      { id: "lion", amount: 200 },
      { id: "rhino", amount: 500 },
      { id: "buffalo", amount: 100 },
    ];
    expect(spinAnimalWheel(stakes, landOn("lion"))).toMatchObject({ winner: "lion", stake: 800, payout: 2760, winStake: 200, win: true });
    expect(spinAnimalWheel(stakes, landOn("leopard"))).toMatchObject({ stake: 800, payout: 0, win: false });
  });

  it("awards free spins and no credits when Free lands on a stake", () => {
    expect(spinAnimalWheel(at100("free"), landOn("free"))).toMatchObject({
      winner: "free",
      win: true,
      payout: 0,
      freeSpins: FREE_SPIN_AWARD,
      stake: 100,
    });
    expect(spinAnimalWheel(at100("lion"), landOn("free"))).toMatchObject({ win: false, freeSpins: 0 });
    expect(spinAnimalWheel(at100("lion"), landOn("lion"))).toMatchObject({ freeSpins: 0 });
  });

  it("spreads copies of each symbol at least three segments apart", () => {
    for (const animal of ANIMALS) {
      const positions = WHEEL.flatMap((id, i) => (id === animal.id ? [i] : []));
      if (positions.length < 2) continue;
      for (let i = 0; i < positions.length; i++) {
        const next = positions[(i + 1) % positions.length];
        const gap = (next - positions[i] + WHEEL_SIZE) % WHEEL_SIZE;
        expect(gap).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("allows up to three symbols per spin", () => {
    expect(MAX_SELECTIONS).toBe(3);
    expect(normalizeSelections(["lion", "rhino", "free"])).toHaveLength(3);
    expect(() => normalizeSelections(["lion", "rhino", "free", "gold"])).toThrow(RangeError);
  });

  it("totals the stakes", () => {
    expect(animalStake(at100("lion"))).toBe(100);
    expect(animalStake([{ id: "lion", amount: 300 }, { id: "gold", amount: 1200 }])).toBe(1500);
  });

  it("rejects stakes that are not whole numbers within the limits", () => {
    expect(() => normalizeStakes([{ id: "lion", amount: MIN_STAKE - 1 }])).toThrow(RangeError);
    expect(() => normalizeStakes([{ id: "lion", amount: MAX_STAKE + 1 }])).toThrow(RangeError);
    expect(() => normalizeStakes([{ id: "lion", amount: 150.5 }])).toThrow(RangeError);
    expect(() => normalizeStakes([{ id: "lion", amount: NaN }])).toThrow(RangeError);
    expect(() => normalizeStakes([{ id: "dragon" as AnimalId, amount: 100 }])).toThrow(TypeError);
    expect(() => normalizeStakes([])).toThrow(RangeError);
    expect(() => normalizeStakes(at100("lion", "lion"))).toThrow(RangeError);
    expect(normalizeStakes([{ id: "lion", amount: MAX_STAKE }])).toEqual([{ id: "lion", amount: MAX_STAKE }]);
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

  it("returns the payout for each symbol at a given stake", () => {
    expect(animalPayout("lion", 100)).toBe(1380);
    expect(animalPayout("elephant", 100)).toBe(920);
    expect(animalPayout("leopard", 100)).toBe(690);
    expect(animalPayout("rhino", 100)).toBe(552);
    expect(animalPayout("buffalo", 100)).toBe(460);
    expect(animalPayout("diamond", 100)).toBe(2760);
    expect(animalPayout("gold", 100)).toBe(1380);
    expect(animalPayout("silver", 100)).toBe(920);
    expect(animalPayout("free", 100)).toBe(0);
    expect(animalPayout("lion", 300)).toBe(4140);
  });

  it("rejects invalid selections and stakes in the spin", () => {
    expect(() => normalizeSelections([])).toThrow(RangeError);
    expect(() => normalizeSelections(["lion", "lion"])).toThrow(RangeError);
    expect(() => normalizeSelections(["dragon"])).toThrow(TypeError);
    expect(() => normalizeSelections(["lion", "elephant", "leopard", "rhino", "buffalo", "diamond"])).toThrow(RangeError);
    expect(() => spinAnimalWheel(at100("lion"), constant(1))).toThrow(RangeError);
    expect(() => spinAnimalWheel(at100("lion"), constant(NaN))).toThrow(RangeError);
  });

  it("keeps stakes in wheel order regardless of click order", () => {
    expect(normalizeStakes(at100("buffalo", "lion", "rhino")).map(stake => stake.id)).toEqual(["lion", "rhino", "buffalo"]);
  });
});
