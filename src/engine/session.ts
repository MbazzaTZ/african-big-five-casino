import { evaluateBoard, generateBoard, type Board, type Evaluation } from "./game";

export const BETS = [100, 200, 500, 1000, 2000] as const;
export const AUTO_COUNTS = [10, 25, 50, 100] as const;
export const SPEEDS = {
  Normal: { spinMs: 900, stagger: 220 },
  Quick: { spinMs: 450, stagger: 90 },
  Turbo: { spinMs: 150, stagger: 25 },
} as const;

const START_BALANCE = 10000;
const HISTORY_LIMIT = 50;

type Preferences = {
  bet: (typeof BETS)[number];
  speed: keyof typeof SPEEDS;
  autoSpins: (typeof AUTO_COUNTS)[number];
  sound: boolean;
  notify: boolean;
};

interface HistoryEntry {
  round: number;
  bet: number;
  payout: number;
  net: number;
  combo: boolean;
}

export interface Session extends Preferences {
  revision: number;
  balance: number;
  board: Board;
  result: Evaluation | null;
  history: HistoryEntry[];
  totals: { spins: number; bet: number; payout: number; wins: number };
}

export function initialSession(): Session {
  return {
    revision: 0,
    balance: START_BALANCE,
    board: generateBoard(),
    result: null,
    bet: BETS[0],
    speed: "Normal",
    autoSpins: AUTO_COUNTS[0],
    sound: true,
    notify: true,
    history: [],
    totals: { spins: 0, bet: 0, payout: 0, wins: 0 },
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
            const saved = request.result as Session | undefined;
            let storage: Pick<Storage, "getItem"> | undefined;
            if (saved === undefined) {
              try { storage = legacy(); } catch { /* Legacy storage is optional. */ }
            }
            const previous = saved ?? migrateLegacy(storage);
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
      return transact(state => ({ ...state, ...patch }));
    },
    reset(revision: number) {
      return transact(state => {
        if (state.revision !== revision) return state;
        const { balance, board, result, history, totals } = initialSession();
        return { ...state, balance, board, result, history, totals };
      });
    },
    spin(revision: number) {
      return transact(state => {
        const bet = state.bet;
        if (state.revision !== revision || state.balance < bet) return state;

        // Debit, outcome and payout commit together before the reels animate.
        // Reusing the same revision cannot debit or pay a second time.
        const board = makeBoard();
        const result = evaluateBoard(board, bet);
        const balance = state.balance - bet + result.total;
        const totals = {
          spins: state.totals.spins + 1,
          bet: state.totals.bet + bet,
          payout: state.totals.payout + result.total,
          wins: state.totals.wins + Number(result.total > 0),
        };
        if (![balance, ...Object.values(totals)].every(Number.isSafeInteger)) {
          throw new RangeError("Game credits exceed the supported range.");
        }
        const entry = {
          round: totals.spins,
          bet,
          payout: result.total,
          net: result.total - bet,
          combo: result.combo,
        };
        return { ...state, balance, board, result, totals, history: [entry, ...state.history].slice(0, HISTORY_LIMIT) };
      });
    },
  };
}
