/**
 * Animal Spin: pick one or more animals, spin a 20-segment wheel, and win if the
 * landed animal was selected.
 *
 * Demo paytable (no approved Animal Spin paytable exists in this repo):
 * - Each animal's chance is its wheel segments divided by WHEEL_SIZE.
 * - Each multiplier is 0.92 divided by that chance, rounded to two decimals, so
 *   every animal returns about 92% of its stake in expectation.
 * - Every selected animal costs one bet. A win pays the landed animal's multiplier
 *   times the bet; losing selections pay nothing.
 */

export const ANIMAL_RTP_TARGET = 0.92;

export const ANIMALS = [
  { id: "lion", name: "Simba", segments: 2, multiplier: 9.2 },
  { id: "elephant", name: "Tembo", segments: 3, multiplier: 6.13 },
  { id: "leopard", name: "Chui", segments: 4, multiplier: 4.6 },
  { id: "rhino", name: "Kifaru", segments: 5, multiplier: 3.68 },
  { id: "buffalo", name: "Nyati", segments: 6, multiplier: 3.07 },
] as const;

export type Animal = (typeof ANIMALS)[number];
export type AnimalId = Animal["id"];

export const WHEEL_SIZE = ANIMALS.reduce((sum, animal) => sum + animal.segments, 0);
export const MAX_SELECTIONS = ANIMALS.length;

/** Segment order on the wheel. Each animal appears as many times as its segment count. */
export const WHEEL: readonly AnimalId[] = ANIMALS.flatMap(animal =>
  Array.from({ length: animal.segments }, () => animal.id)
);

export type AnimalRng = () => number;

export interface AnimalOutcome {
  segment: number;
  winner: AnimalId;
  stake: number;
  payout: number;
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

/** Validates a selection and returns it in canonical wheel order. */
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

/** Total stake for a selection: one bet per selected animal. */
export function animalStake(selections: readonly string[], bet: number): number {
  assertBet(bet);
  return normalizeSelections(selections).length * bet;
}

/** Credits paid if this animal lands on the wheel, for one bet. */
export function animalPayout(id: AnimalId, bet: number): number {
  assertBet(bet);
  const animal = BY_ID.get(id);
  if (!animal) throw new TypeError(`Unknown animal: ${String(id)}.`);
  return Math.round(bet * animal.multiplier);
}

/** Spins the wheel with the injected RNG. Returns the landed segment and the result. */
export function spinAnimalWheel(selections: readonly string[], bet: number, rng: AnimalRng): AnimalOutcome {
  const chosen = normalizeSelections(selections);
  assertBet(bet);
  const value = rng();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError("RNG must return a finite number in [0, 1).");
  }
  const segment = Math.floor(value * WHEEL_SIZE);
  const winner = WHEEL[segment];
  const win = chosen.includes(winner);
  return {
    segment,
    winner,
    stake: chosen.length * bet,
    payout: win ? animalPayout(winner, bet) : 0,
    win,
  };
}

/**
 * Expected return for a selection, as a fraction of its stake. Each animal wins
 * with probability segments / WHEEL_SIZE and pays its multiplier.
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

/** Lowest and highest expected return across every selection of a given size. */
export function animalReturnRange(count: number, bet = 100): { min: number; max: number } {
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_SELECTIONS) {
    throw new RangeError(`Selection size must be between 1 and ${MAX_SELECTIONS}.`);
  }
  let min = Infinity;
  let max = -Infinity;
  const ids = ANIMALS.map(animal => animal.id);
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
