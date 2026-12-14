import { evaluateBoard, generateBoard, type Board, type Evaluation } from "./game";
import {
  normalizeStakes,
  spinAnimalWheel,
  type AnimalId,
  type AnimalOutcome,
  type AnimalRng,
  type AnimalStake,
  WHEEL,
} from "./animal";

export const BETS = [100, 200, 500, 1000, 2000] as const;
export const AUTO_COUNTS = [10, 25, 50, 100] as const;
export const SPEEDS = {
  Normal: { spinMs: 900, stagger: 220 },
  Quick: { spinMs: 450, stagger: 90 },
  Turbo: { spinMs: 150, stagger: 25 },
} as const;
export const GAMES = ["casino", "animal"] as const;
export type GameId = (typeof GAMES)[number];

const START_BALANCE = 10000;
const HISTORY_LIMIT = 50;

type Preferences = {
  bet: (typeof BETS)[number];
  speed: keyof typeof SPEEDS;
  autoSpins: (typeof AUTO_COUNTS)[number];
  sound: boolean;
  notify: boolean;
  game: GameId;
};

interface HistoryEntry {
  round: number;
  bet: number;
  payout: number;
  net: number;
  combo: boolean;
  free: boolean;
}

export interface AnimalResult extends AnimalOutcome {
  round: number;
  /** The symbols and stakes this spin was played with, in wheel order. */
  stakes: AnimalStake[];
}

export interface AnimalState {
  /** The symbols and stakes chosen on the Animal Spin screen, in wheel order. */
  stakes: AnimalStake[];
  result: AnimalResult | null;
  history: AnimalResult[];
  totals: { spins: number; stake: number; payout: number; wins: number };
}

export interface Session extends Preferences {
  revision: number;
  balance: number;
  board: Board;
  result: Evaluation | null;
  /** Free spins still to play. They cost nothing, so the balance is not debited. */
  freeSpins: number;
  history: HistoryEntry[];
  totals: { spins: number; bet: number; payout: number; wins: number };
  /** Animal Spin state. Shares the same balance and bet as the Casino. */
  animal: AnimalState;
}

function initialAnimal(): AnimalState {
  return {
    stakes: [],
    result: null,
    history: [],
    totals: { spins: 0, stake: 0, payout: 0, wins: 0 },
  };
}

export function initialSession(): Session {
  return {
    revision: 0,
    balance: START_BALANCE,
    board: generateBoard(),
    result: null,
    freeSpins: 0,
    bet: BETS[0],
    speed: "Normal",
    autoSpins: AUTO_COUNTS[0],
    sound: true,
    notify: true,
    game: "casino",
    history: [],
    totals: { spins: 0, bet: 0, payout: 0, wins: 0 },
    animal: initialAnimal(),
  };
}

/** Fills in fields that older saves do not have, and drops values that are no longer valid. */
function normalizeSession(saved: Partial<Session>): Session {
  const base = initialSession();
  const game = (GAMES as readonly string[]).includes(saved.game as string) ? (saved.game as GameId) : base.game;
  return {
    ...base,
    ...saved,
    game,
    freeSpins: typeof saved.freeSpins === "number" ? saved.freeSpins : 0,
    animal: normalizeAnimal(saved.animal, BETS.find(amount => amount === saved.bet) ?? BETS[0]),
  };
}

/** Converts a saved stake: older saves named a symbol, newer ones name a segment. */
function fromSaved(entry: unknown): AnimalStake {
  const raw = (entry ?? {}) as { segment?: unknown; id?: unknown; amount?: unknown };
  const segment = typeof raw.segment === "number" ? raw.segment : WHEEL.indexOf(raw.id as AnimalId);
  return { segment, amount: raw.amount as number };
}

function normalizeAnimal(raw: Partial<AnimalState> | undefined, bet: number): AnimalState {
  const base = initialAnimal();
  if (!raw || typeof raw !== "object") return base;
  let stakes: AnimalStake[];
  try {
    if (Array.isArray(raw.stakes)) {
      stakes = normalizeStakes(raw.stakes.map(fromSaved));
    } else if (Array.isArray((raw as { selections?: unknown }).selections)) {
      // Saves from when stakes were per symbol: each symbol's stake moves to its first segment.
      const legacy = (raw as { selections: string[] }).selections.map(id => fromSaved({ id, amount: bet }));
      stakes = normalizeStakes(legacy);
    } else {
      stakes = [];
    }
  } catch {
    stakes = [];
  }
  const history = Array.isArray(raw.history) ? raw.history.slice(0, HISTORY_LIMIT) : [];
  const totals = raw.totals && typeof raw.totals === "object" ? { ...base.totals, ...raw.totals } : base.totals;
  return {
    stakes,
    result: raw.result && typeof raw.result === "object"
      ? {
          ...raw.result,
          stakes: Array.isArray(raw.result.stakes) ? raw.result.stakes : [],
          winStake: typeof raw.result.winStake === "number" ? raw.result.winStake : 0,
          freeSpins: typeof raw.result.freeSpins === "number" ? raw.result.freeSpins : 0,
        }
      : null,
    history,
    totals,
  };
}

function migrateLegacy(storage: Pick<Storage, "getItem"> | undefined): Session {
  const state = initialSession();
  try {
    const saved = storage?.getItem("safari-balance");
    const balance = saved?.trim() ? Math.floor(Number(saved)) : NaN;
    if (Number.isSafeInteger(balance) && balance >= 0) state.balance = balance;
    for (const key of ["sound", "notify"] as const) {
      const value = storage?.getItem(`safari-${key}`);
      if (value === "on" || value === "off") state[key] = value === "on";
    }
  } catch {
    // Legacy storage can be blocked independently of IndexedDB.
  }
  return state;
}

const STORE = "session";

export function createSessionStore(
  databaseName = "safari-game",
  legacy: () => Pick<Storage, "getItem"> | undefined = () => globalThis.localStorage,
  makeBoard = generateBoard,
  makeAnimalRng: AnimalRng = Math.random,
) {
  function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        request.onsuccess = () => request.result.close();
        reject(new Error("Game storage is blocked by another tab."));
      };
      request.onsuccess = () => resolve(request.result);
    });
  }

  async function transact(change: (state: Session) => Session) {
    const db = await open();
    try {
      return await new Promise<{ state: Session; applied: boolean }>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite", { durability: "strict" });
        const store = tx.objectStore(STORE);
        const request = store.get("current");
        let response: { state: Session; applied: boolean };
        let failure: unknown;
        tx.oncomplete = () => resolve(response);
        tx.onabort = () => reject(failure ?? tx.error ?? new Error("Game storage transaction aborted."));
        request.onsuccess = () => {
          try {
            const saved = request.result as Partial<Session> | undefined;
            let storage: Pick<Storage, "getItem"> | undefined;
            if (saved === undefined) {
              try { storage = legacy(); } catch { /* Legacy storage is optional. */ }
            }
            const previous = saved === undefined ? migrateLegacy(storage) : normalizeSession(saved);
            const next = change(previous);
            const applied = next !== previous;
            const state = applied ? { ...next, revision: previous.revision + 1 } : next;
            response = { state, applied };
            if (saved === undefined || applied) store.put(state, "current");
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
      });
    } finally {
      db.close();
    }
  }

  return {
    async load() {
      return (await transact(state => state)).state;
    },
    preferences(patch: Partial<Preferences>) {
      if (patch.game !== undefined && !(GAMES as readonly string[]).includes(patch.game)) {
        return transact(state => state);
      }
      return transact(state => ({ ...state, ...patch }));
    },
    reset(revision: number) {
      return transact(state => {
        if (state.revision !== revision) return state;
        const { balance, board, result, freeSpins, history, totals } = initialSession();
        // Both games share the balance, so resetting clears Animal Spin results too.
        return {
          ...state,
          balance,
          board,
          result,
          freeSpins,
          history,
          totals,
          // Stakes belong to the old balance, so they are cleared too.
          animal: initialAnimal(),
        };
      });
    },
    /** Saves the Animal Spin stakes. Invalid stakes leave the state unchanged. */
    setAnimalStakes(stakes: readonly AnimalStake[]) {
      return transact(state => {
        // An empty list is valid: it is what remains after removing the last segment.
        let chosen: AnimalStake[];
        try {
          chosen = stakes.length === 0 ? [] : normalizeStakes(stakes);
        } catch {
          return state;
        }
        if (JSON.stringify(chosen) === JSON.stringify(state.animal.stakes)) return state;
        return { ...state, animal: { ...state.animal, stakes: chosen } };
      });
    },
    spin(revision: number) {
      return transact(state => {
        const bet = state.bet;
        const pending = state.freeSpins ?? 0;
        const free = pending > 0;
        if (state.revision !== revision || (!free && state.balance < bet)) return state;

        // Debit, outcome and payout commit together before the reels animate.
        // Reusing the same revision cannot debit or pay a second time.
        const cost = free ? 0 : bet;
        const board = makeBoard();
        const result = evaluateBoard(board, bet);
        // Free spins do not retrigger: only a paid spin can award them.
        const freeSpins = free ? pending - 1 : result.freeSpins;
        const balance = state.balance - cost + result.total;
        const totals = {
          spins: state.totals.spins + 1,
          bet: state.totals.bet + cost,
          payout: state.totals.payout + result.total,
          wins: state.totals.wins + Number(result.total > 0),
        };
        if (![balance, ...Object.values(totals)].every(Number.isSafeInteger)) {
          throw new RangeError("Game credits exceed the supported range.");
        }
        const entry = {
          round: totals.spins,
          bet: cost,
          payout: result.total,
          net: result.total - cost,
          combo: result.combo,
          free,
        };
        return {
          ...state,
          balance,
          board,
          result,
          freeSpins,
          totals,
          history: [entry, ...state.history].slice(0, HISTORY_LIMIT),
        };
      });
    },    /**
     * Animal Spin: debits one bet per selected animal, draws the wheel, pays the
     * landed winner, and stores the result, all in one transaction. Invalid
     * selections, a stale revision or insufficient credits leave the state unchanged.
     */
    spinAnimal(revision: number, stakes: readonly AnimalStake[]) {
      return transact(state => {
        if (state.revision !== revision) return state;
        let chosen: AnimalStake[];
        try {
          chosen = normalizeStakes(stakes);
        } catch {
          return state;
        }
        const total = chosen.reduce((sum, stake) => sum + stake.amount, 0);
        if (state.balance < total) return state;

        const outcome = spinAnimalWheel(chosen, makeAnimalRng);
        const balance = state.balance - outcome.stake + outcome.payout;
        const freeSpins = state.freeSpins + outcome.freeSpins;
        const totals = {
          spins: state.animal.totals.spins + 1,
          stake: state.animal.totals.stake + outcome.stake,
          payout: state.animal.totals.payout + outcome.payout,
          wins: state.animal.totals.wins + Number(outcome.win),
        };
        if (![balance, freeSpins, ...Object.values(totals)].every(Number.isSafeInteger)) {
          throw new RangeError("Game credits exceed the supported range.");
        }
        const result: AnimalResult = { round: totals.spins, stakes: chosen, ...outcome };
        return {
          ...state,
          balance,
          freeSpins,
          animal: {
            stakes: chosen,
            result,
            history: [result, ...state.animal.history].slice(0, HISTORY_LIMIT),
            totals,
          },
        };
      });
    },
  };
}
