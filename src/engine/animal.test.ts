import { describe, expect, it } from "vitest";
import {
  ANIMALS,
  FREE_SPIN_AWARD,
  MAX_SELECTIONS,
  MAX_STAKE,
  MIN_STAKE,
  WHEEL,
  WHEEL_SIZE,
  animalStake,
  expectedSegmentReturn,
  normalizeStakes,
  segmentPayout,
  spinAnimalWheel,
  type AnimalStake,
} from "./animal";

const constant = (value: number) => () => value;
/** An RNG value that lands on the given segment. */
const land = (segment: number) => constant((segment + 0.5) / WHEEL_SIZE);
/** The first segment of a symbol. */
const first = (id: string) => WHEEL.indexOf(id as (typeof WHEEL)[number]);
const stake = (segment: number, amount = 100): AnimalStake => ({ segment, amount });

describe("Animal Spin engine", () => {
  it("builds a 30-segment wheel whose odds match the segment counts", () => {
    expect(WHEEL_SIZE).toBe(30);
    expect(WHEEL).toHaveLength(30);
    for (const animal of ANIMALS) {
      expect(WHEEL.filter(id => id === animal.id)).toHaveLength(animal.segments);
    }
  });

  it("spreads copies of each symbol at least three segments apart", () => {
    for (const animal of ANIMALS) {
      const positions = WHEEL.flatMap((id, i) => (id === animal.id ? [i] : []));
      if (positions.length < 2) continue;
      for (let i = 0; i < positions.length; i++) {
        const next = positions[(i + 1) % positions.length];
        expect((next - positions[i] + WHEEL_SIZE) % WHEEL_SIZE).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("maps the RNG onto the landed segment deterministically", () => {
    expect(spinAnimalWheel([stake(0)], constant(0))).toMatchObject({ segment: 0, winner: WHEEL[0] });
    expect(spinAnimalWheel([stake(29)], constant(0.999999))).toMatchObject({ segment: 29, winner: WHEEL[29] });
  });

  it("pays only the exact segment that lands, at that symbol's own multiplier", () => {
    expect(spinAnimalWheel([stake(first("lion"), 300)], land(first("lion")))).toMatchObject({
      stake: 300,
      winStake: 300,
      payout: 300 * 35,
      win: true,
    });
    expect(spinAnimalWheel([stake(first("diamond"), 100)], land(first("diamond")))).toMatchObject({ payout: 4700 });
  });

  it("gives each paying symbol its own multiplier", () => {
    const paying = ANIMALS.filter(animal => animal.freeSpins === 0).map(animal => animal.multiplier);
    expect(new Set(paying).size).toBe(paying.length);
    expect(ANIMALS.find(animal => animal.id === "free")!.multiplier).toBe(0);
  });

  it("does not pay a different segment of the same symbol", () => {
    const lions = WHEEL.flatMap((id, i) => (id === "lion" ? [i] : []));
    expect(lions).toHaveLength(2);
    expect(spinAnimalWheel([stake(lions[0])], land(lions[1]))).toMatchObject({ win: false, payout: 0, winStake: 0 });
  });

  it("charges every stake and pays only the landed segment", () => {
    const stakes = [stake(first("lion"), 200), stake(first("rhino"), 500), stake(first("buffalo"), 100)];
    expect(spinAnimalWheel(stakes, land(first("lion")))).toMatchObject({ stake: 800, payout: 7000, winStake: 200, win: true });
    expect(spinAnimalWheel(stakes, land(first("leopard")))).toMatchObject({ stake: 800, payout: 0, win: false });
  });

  it("awards free spins and no credits when a selected Free segment lands", () => {
    expect(spinAnimalWheel([stake(first("free"))], land(first("free")))).toMatchObject({
      win: true,
      payout: 0,
      freeSpins: FREE_SPIN_AWARD,
      stake: 100,
    });
    expect(segmentPayout(first("free"), 100)).toBe(0);
    expect(spinAnimalWheel([stake(first("lion"))], land(first("free")))).toMatchObject({ win: false, freeSpins: 0 });
  });

  it("averages about 92% across the paying segments", () => {
    expect(expectedSegmentReturn()).toBeGreaterThan(0.915);
    expect(expectedSegmentReturn()).toBeLessThan(0.925);
  });

  it("totals the stakes", () => {
    expect(animalStake([stake(0, 100)])).toBe(100);
    expect(animalStake([stake(0, 300), stake(5, 1200)])).toBe(1500);
  });

  it("allows up to eight segments per spin", () => {
    expect(MAX_SELECTIONS).toBe(8);
    expect(normalizeStakes([0, 1, 2, 3, 4, 5, 6, 7].map(segment => stake(segment)))).toHaveLength(8);
    expect(() => normalizeStakes([0, 1, 2, 3, 4, 5, 6, 7, 8].map(segment => stake(segment)))).toThrow(RangeError);
  });

  it("rejects invalid stakes and segments", () => {
    expect(() => normalizeStakes([stake(0, MIN_STAKE - 1)])).toThrow(RangeError);
    expect(() => normalizeStakes([stake(0, MAX_STAKE + 1)])).toThrow(RangeError);
    expect(() => normalizeStakes([stake(0, 150.5)])).toThrow(RangeError);
    expect(() => normalizeStakes([stake(0, NaN)])).toThrow(RangeError);
    expect(() => normalizeStakes([stake(WHEEL_SIZE)])).toThrow(RangeError);
    expect(() => normalizeStakes([stake(-1)])).toThrow(RangeError);
    expect(() => normalizeStakes([stake(1.5)])).toThrow(RangeError);
    expect(() => normalizeStakes([])).toThrow(RangeError);
    expect(() => normalizeStakes([stake(4), stake(4)])).toThrow(RangeError);
    expect(() => spinAnimalWheel([stake(0)], constant(1))).toThrow(RangeError);
    expect(() => spinAnimalWheel([stake(0)], constant(NaN))).toThrow(RangeError);
  });

  it("keeps stakes in wheel order regardless of click order", () => {
    expect(normalizeStakes([stake(20), stake(3), stake(11)]).map(item => item.segment)).toEqual([3, 11, 20]);
  });
});
