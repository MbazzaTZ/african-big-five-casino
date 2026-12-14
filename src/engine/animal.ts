/**
 * Animal Spin: tap up to eight segments on a 30-segment wheel and set a stake on
 * each. A stake wins only if the wheel stops on that exact segment.
 *
 * Demo paytable (no approved Animal Spin paytable exists in this repo):
 * - Every segment has a 1-in-30 chance (WHEEL_SIZE).
 * - A paying segment pays its own symbol's multiplier times its stake (see ANIMALS).
 *   The multipliers average about 27.6, so a paying segment returns about 92% in expectation.
 * - Free segments pay no credits. Landing on a selected Free segment adds
 *   FREE_SPIN_AWARD free spins to the Casino. Its value is not in the 92% figure.
 */

export const ANIMAL_RTP_TARGET = 0.92;
export const FREE_SPIN_AWARD = 5;
export const MAX_SELECTIONS = 8;
export const MIN_STAKE = 100;
export const MAX_STAKE = 1_000_000;

/**
 * Each symbol's multiplier: credits per TZS staked on a segment that lands.
 * Weighted by segment count, the paying multipliers average 27.6 (about 92%).
 */
export const ANIMALS = [
  { id: "lion", name: "Simba", segments: 2, freeSpins: 0, multiplier: 35 },
  { id: "elephant", name: "Tembo", segments: 3, freeSpins: 0, multiplier: 28 },
  { id: "leopard", name: "Chui", segments: 4, freeSpins: 0, multiplier: 26 },
  { id: "rhino", name: "Kifaru", segments: 5, freeSpins: 0, multiplier: 24 },
  { id: "buffalo", name: "Nyati", segments: 6, freeSpins: 0, multiplier: 21 },
  { id: "diamond", name: "Diamond", segments: 1, freeSpins: 0, multiplier: 47 },
  { id: "gold", name: "Gold", segments: 2, freeSpins: 0, multiplier: 38 },
  { id: "silver", name: "Silver", segments: 3, freeSpins: 0, multiplier: 30 },
  { id: "free", name: "Free", segments: 4, freeSpins: FREE_SPIN_AWARD, multiplier: 0 },
] as const;

export type Animal = (typeof ANIMALS)[number];
export type AnimalId = Animal["id"];

export const WHEEL_SIZE = ANIMALS.reduce((sum, animal) => sum + animal.segments, 0);


/**
 * Segment order on the wheel. Each symbol appears as many times as its segment
 * count, with copies at least 3 segments apart. The order is fixed, so a saved
 * result is the same after a refresh.
 */
export const WHEEL: readonly AnimalId[] = [
  "leopard", "buffalo", "rhino", "silver", "free", "buffalo", "leopard", "free", "gold", "elephant",
  "lion", "rhino", "silver", "free", "buffalo", "gold", "leopard", "buffalo", "rhino", "leopard",
  "free", "diamond", "elephant", "rhino", "buffalo", "silver", "lion", "rhino", "buffalo", "elephant",
];

export type AnimalRng = () => number;

/** A stake on one wheel segment. */
export interface AnimalStake {
  /** Index into WHEEL, from 0 to WHEEL_SIZE - 1. */
  segment: number;
  amount: number;
}

export interface AnimalOutcome {
  segment: number;
  winner: AnimalId;
  /** Total staked across all selected segments. */
  stake: number;
  /** Credits paid for the landed segment's stake; zero on a loss. */
  payout: number;
  /** Amount staked on the landed segment; zero if it was not selected. */
  winStake: number;
  /** Free spins added to the Casino; zero unless a selected Free segment landed. */
  freeSpins: number;
  win: boolean;
}

const BY_ID = new Map<string, Animal>(ANIMALS.map(animal => [animal.id, animal]));

export function animalById(id: string): Animal | undefined {
  return BY_ID.get(id);
}

/** Symbol on a wheel segment. */
export function segmentAnimal(segment: number): Animal {
  assertSegment(segment);
  return BY_ID.get(WHEEL[segment])!;
}

function assertSegment(segment: number) {
  if (!Number.isSafeInteger(segment) || segment < 0 || segment >= WHEEL_SIZE) {
    throw new RangeError(`Segment must be a whole number from 0 to ${WHEEL_SIZE - 1}.`);
  }
}

/** Credits paid for a stake on a segment that lands. Free pays no credits. */
export function segmentPayout(segment: number, amount: number): number {
  assertSegment(segment);
  if (!Number.isSafeInteger(amount) || amount < 1) {
    throw new RangeError("Stake must be a positive whole number of credits.");
  }
  if (segmentAnimal(segment).freeSpins > 0) return 0;
  return Math.round(amount * segmentAnimal(segment).multiplier);
}

/**
 * Validates staked segments and returns them in wheel order. Each stake must be a
 * whole number of TZS between MIN_STAKE and MAX_STAKE, on a distinct segment.
 */
export function normalizeStakes(stakes: readonly AnimalStake[]): AnimalStake[] {
  if (!Array.isArray(stakes)) throw new TypeError("Stakes must be a list.");
  if (stakes.length < 1 || stakes.length > MAX_SELECTIONS) {
    throw new RangeError(`Select between 1 and ${MAX_SELECTIONS} segments.`);
  }
  const seen = new Set<number>();
  for (const stake of stakes) {
    const segment = stake?.segment;
    assertSegment(segment);
    if (seen.has(segment)) throw new RangeError("Each segment can be staked once.");
    seen.add(segment);
    const amount = stake.amount;
    if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < MIN_STAKE || amount > MAX_STAKE) {
      throw new RangeError(`Stake must be a whole number from ${MIN_STAKE} to ${MAX_STAKE}.`);
    }
  }
  return stakes.map(stake => ({ segment: stake.segment, amount: stake.amount })).sort((a, b) => a.segment - b.segment);
}

/** Total stake across all selected segments. */
export function animalStake(stakes: readonly AnimalStake[]): number {
  return normalizeStakes(stakes).reduce((sum, stake) => sum + stake.amount, 0);
}

/** Spins the wheel with the injected RNG and settles every staked segment at once. */
export function spinAnimalWheel(stakes: readonly AnimalStake[], rng: AnimalRng): AnimalOutcome {
  const chosen = normalizeStakes(stakes);
  const value = rng();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError("RNG must return a finite number in [0, 1).");
  }
  const segment = Math.floor(value * WHEEL_SIZE);
  const winner = WHEEL[segment];
  const hit = chosen.find(stake => stake.segment === segment);
  return {
    segment,
    winner,
    stake: chosen.reduce((sum, stake) => sum + stake.amount, 0),
    payout: hit ? segmentPayout(segment, hit.amount) : 0,
    winStake: hit ? hit.amount : 0,
    freeSpins: hit ? segmentAnimal(segment).freeSpins : 0,
    win: Boolean(hit),
  };
}

/** Average expected return of a stake on a paying segment, as a fraction of the stake. */
export function expectedSegmentReturn(): number {
  const paying = ANIMALS.filter(animal => animal.freeSpins === 0);
  const segments = paying.reduce((sum, animal) => sum + animal.segments, 0);
  const total = paying.reduce((sum, animal) => sum + animal.multiplier * animal.segments, 0);
  return total / segments / WHEEL_SIZE;
}
