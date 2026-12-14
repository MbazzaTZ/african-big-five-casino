/**
 * Animal Spin: pick one or more symbols, spin a 30-segment wheel, and win if the
 * landed symbol was selected.
 *
 * Demo paytable (no approved Animal Spin paytable exists in this repo). Each symbol
 * has its own stake, in TZS:
 * - Each symbol's chance is its wheel segments divided by WHEEL_SIZE.
 * - Paying symbols use a multiplier of 0.92 divided by that chance, rounded to two
 *   decimals, so each one returns about 92% of its stake in expectation.
 * - Each selected symbol costs its own stake. A win on a paying symbol pays its
 *   multiplier times the stake on that symbol.
 * - Free lands on 4 of 30 segments. A win on Free pays no credits and adds
 *   FREE_SPIN_AWARD free spins to the Casino. Its value is not in the 92% figure.
 */

export const ANIMAL_RTP_TARGET = 0.92;
export const FREE_SPIN_AWARD = 5;
export const MAX_SELECTIONS = 5;

export const ANIMALS = [
  { id: "lion", name: "Simba", segments: 2, multiplier: 13.8, freeSpins: 0 },
  { id: "elephant", name: "Tembo", segments: 3, multiplier: 9.2, freeSpins: 0 },
  { id: "leopard", name: "Chui", segments: 4, multiplier: 6.9, freeSpins: 0 },
  { id: "rhino", name: "Kifaru", segments: 5, multiplier: 5.52, freeSpins: 0 },
  { id: "buffalo", name: "Nyati", segments: 6, multiplier: 4.6, freeSpins: 0 },
  { id: "diamond", name: "Diamond", segments: 1, multiplier: 27.6, freeSpins: 0 },
  { id: "gold", name: "Gold", segments: 2, multiplier: 13.8, freeSpins: 0 },
  { id: "silver", name: "Silver", segments: 3, multiplier: 9.2, freeSpins: 0 },
  { id: "free", name: "Free", segments: 4, multiplier: 0, freeSpins: FREE_SPIN_AWARD },
] as const;

export type Animal = (typeof ANIMALS)[number];
export type AnimalId = Animal["id"];

export const WHEEL_SIZE = ANIMALS.reduce((sum, animal) => sum + animal.segments, 0);

/**
 * Segment order on the wheel. Each symbol appears as many times as its segment
 * count, scattered in a fixed random order (generated once with a seeded shuffle).
 * A fixed order keeps a saved result identical after a refresh.
 */
export const WHEEL: readonly AnimalId[] = [
  "elephant", "gold", "buffalo", "silver", "silver", "free", "buffalo", "leopard", "leopard", "buffalo",
  "rhino", "rhino", "rhino", "diamond", "buffalo", "elephant", "lion", "buffalo", "silver", "buffalo",
  "free", "free", "gold", "leopard", "leopard", "lion", "free", "rhino", "rhino", "elephant",
];

export type AnimalRng = () => number;

/** Smallest and largest stake a player can place on one symbol, in TZS. */
export const MIN_STAKE = 100;
export const MAX_STAKE = 1_000_000;

/** A symbol the player backed, with the TZS staked on it. */
export interface AnimalStake {
  id: AnimalId;
  amount: number;
}

export interface AnimalOutcome {
  segment: number;
  winner: AnimalId;
  /** Total staked across all selected symbols. */
  stake: number;
  /** Credits paid for the landed symbol's stake; zero on a loss. */
  payout: number;
  /** Amount staked on the landed symbol; zero if it was not selected. */
  winStake: number;
  /** Free spins added to the Casino by this spin; zero unless Free was won. */
  freeSpins: number;
  win: boolean;
}

const BY_ID = new Map<string, Animal>(ANIMALS.map(animal => [animal.id, animal]));

export function animalById(id: string): Animal | undefined {
  return BY_ID.get(id);
}

function assertBet(bet: number) {
  if (!Number.isSafeInteger(bet) || bet < 1) {
    throw new RangeError("Bet must be a positive whole number of credits.");
  }
}

/** Validates selected symbols (ids only) and returns them in canonical wheel order. */
export function normalizeSelections(selections: readonly string[]): AnimalId[] {
  if (!Array.isArray(selections)) throw new TypeError("Selections must be a list of animal ids.");
  if (selections.length < 1 || selections.length > MAX_SELECTIONS) {
    throw new RangeError(`Select between 1 and ${MAX_SELECTIONS} animals.`);
  }
  const unique = new Set(selections);
  if (unique.size !== selections.length) throw new RangeError("Each animal can be selected once.");
  for (const id of selections) {
    if (!BY_ID.has(id)) throw new TypeError(`Unknown animal: ${String(id)}.`);
  }
  return ANIMALS.filter(animal => unique.has(animal.id)).map(animal => animal.id);
}

/**
 * Validates staked symbols and returns them in canonical wheel order. Each stake
 * must be a whole number of TZS between MIN_STAKE and MAX_STAKE.
 */
export function normalizeStakes(stakes: readonly AnimalStake[]): AnimalStake[] {
  if (!Array.isArray(stakes)) throw new TypeError("Stakes must be a list.");
  const ids = normalizeSelections(stakes.map(stake => stake?.id));
  const byId = new Map(stakes.map(stake => [stake.id, stake.amount]));
  return ids.map(id => {
    const amount = byId.get(id);
    if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < MIN_STAKE || amount > MAX_STAKE) {
      throw new RangeError(`Stake for ${id} must be a whole number from ${MIN_STAKE} to ${MAX_STAKE}.`);
    }
    return { id, amount };
  });
}

/** Total stake across all selected symbols. */
export function animalStake(stakes: readonly AnimalStake[]): number {
  return normalizeStakes(stakes).reduce((sum, stake) => sum + stake.amount, 0);
}

/** Credits paid if this symbol lands, for the amount staked on it. Free pays no credits. */
export function animalPayout(id: AnimalId, amount: number): number {
  if (!Number.isSafeInteger(amount) || amount < 1) {
    throw new RangeError("Stake must be a positive whole number of credits.");
  }
  const animal = BY_ID.get(id);
  if (!animal) throw new TypeError(`Unknown animal: ${String(id)}.`);
  return Math.round(amount * animal.multiplier);
}

/** Spins the wheel with the injected RNG and settles every staked symbol at once. */
export function spinAnimalWheel(stakes: readonly AnimalStake[], rng: AnimalRng): AnimalOutcome {
  const chosen = normalizeStakes(stakes);
  const value = rng();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError("RNG must return a finite number in [0, 1).");
  }
  const segment = Math.floor(value * WHEEL_SIZE);
  const winner = WHEEL[segment];
  const hit = chosen.find(stake => stake.id === winner);
  const winnerRule = BY_ID.get(winner)!;
  return {
    segment,
    winner,
    stake: chosen.reduce((sum, stake) => sum + stake.amount, 0),
    payout: hit ? animalPayout(winner, hit.amount) : 0,
    winStake: hit ? hit.amount : 0,
    freeSpins: hit ? winnerRule.freeSpins : 0,
    win: Boolean(hit),
  };
}

/**
 * Expected credit return for a selection, as a fraction of its stake. Each paying
 * symbol wins with probability segments / WHEEL_SIZE and pays its multiplier.
 * Free contributes no credits here; its spins are valued separately.
 */
export function expectedAnimalReturn(selections: readonly string[], bet = 100): number {
  const chosen = normalizeSelections(selections);
  assertBet(bet);
  const expectedPayout = chosen.reduce((sum, id) => {
    const animal = BY_ID.get(id)!;
    return sum + (animal.segments / WHEEL_SIZE) * animalPayout(id, bet);
  }, 0);
  return expectedPayout / (chosen.length * bet);
}

/**
 * Lowest and highest expected return across every selection of paying symbols
 * for a given size. Free is excluded because it returns no credits.
 */
export function animalReturnRange(count: number, bet = 100): { min: number; max: number } {
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_SELECTIONS) {
    throw new RangeError(`Selection size must be between 1 and ${MAX_SELECTIONS}.`);
  }
  const ids = ANIMALS.filter(animal => animal.multiplier > 0).map(animal => animal.id);
  let min = Infinity;
  let max = -Infinity;
  const pick = (start: number, chosen: AnimalId[]) => {
    if (chosen.length === count) {
      const value = expectedAnimalReturn(chosen, bet);
      min = Math.min(min, value);
      max = Math.max(max, value);
      return;
    }
    for (let i = start; i < ids.length; i++) pick(i + 1, [...chosen, ids[i]]);
  };
  pick(0, []);
  return { min, max };
}
