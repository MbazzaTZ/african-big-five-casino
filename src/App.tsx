import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2, VolumeX, Bell, BellOff, RotateCcw, Info, X } from "lucide-react";
import {
  COLS,
  FREE_SPIN_AWARD,
  JACKPOT_PRIZE,
  PAYOUT_SCALE,
  SYMBOLS,
  generateBoard,
  multiplierFor,
  randomSymbol,
  type Board,
  type Evaluation,
} from "./engine/game";
import { AUTO_COUNTS, BETS, GAMES, SPEEDS, createSessionStore, type AnimalResult, type GameId, type Session } from "./engine/session";
import { MAX_SELECTIONS, MIN_STAKE, WHEEL_SIZE, animalById, type AnimalStake } from "./engine/animal";
import { AnimalSpin, type WheelTurn } from "./AnimalSpin";
import { buildSpinSchedule } from "./engine/animalSchedule";
import { Sfx } from "./sound";
import "./App.css";

const TOAST_MS = 3500;
/** Auto spin counts for Animal Spin, starting at 5. */
const ANIMAL_AUTO_COUNTS = [5, 10, 25, 50, 100] as const;

/** Counts offered when an auto run ends. The finished run's count is always included. */
const AUTO_OFFER_OPTIONS = [10, 20, 30] as const;

/** Asks, when an auto run ends, whether to continue with another round of auto spins. */
function AutoOffer({ finished, bet, balance, onAnswer }: {
  finished: number;
  bet: number;
  balance: number;
  onAnswer: (count: number | null) => void;
}) {
  const options = [...new Set<number>([finished, ...AUTO_OFFER_OPTIONS])].sort((x, y) => x - y);
  const eligible = Math.floor(balance / bet);
  const anyAffordable = options.some(count => balance >= count * bet);
  return (
    <div className="jackpot-overlay" role="dialog" aria-modal="true" aria-labelledby="auto-offer-title">
      <div className="auto-offer-card">
        <h2 id="auto-offer-title">Auto spins finished</h2>
        <p className="auto-offer-text">
          {anyAffordable
            ? `Continue auto spins? Each spin costs TZS ${money(bet)}. Balance: TZS ${money(balance)}.`
            : `Balance TZS ${money(balance)} covers ${eligible} ${eligible === 1 ? "spin" : "spins"} at this bet. No run is available.`}
        </p>
        <div className="auto-offer-choices" role="group" aria-label="Spins to continue with">
          {options.map(count => {
            const cost = count * bet;
            const covered = balance >= cost;
            return (
              <button
                type="button"
                key={count}
                className={count === finished ? "auto-offer-option recommended" : "auto-offer-option"}
                autoFocus={count === finished}
                disabled={!covered}
                title={covered ? `Costs TZS ${money(cost)}` : `Costs TZS ${money(cost)}, more than your balance`}
                onClick={() => onAnswer(count)}
              >
                <strong>{count} spins</strong>
                <span className="auto-offer-cost">TZS {money(cost)}</span>
              </button>
            );
          })}
        </div>
        <button type="button" className="auto-offer-no" onClick={() => onAnswer(null)}>
          No
        </button>
      </div>
    </div>
  );
}
const SPEED_NAMES = Object.keys(SPEEDS) as (keyof typeof SPEEDS)[];
const sessionStore = createSessionStore();

type ToastTone = "win" | "gold" | "warn" | "info";

interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  body?: string;
}

interface TimerBag {
  current: number[];
}

const money = (value: number) => value.toLocaleString("en-US");

function clearTimers(bag: TimerBag) {
  for (const id of bag.current) {
    window.clearTimeout(id);
    window.clearInterval(id);
  }
  bag.current = [];
}

function ToastItem({ toast, onDone }: { toast: Toast; onDone: (id: number) => void }) {
  useEffect(() => {
    const id = window.setTimeout(() => onDone(toast.id), TOAST_MS);
    return () => window.clearTimeout(id);
  }, [toast.id, onDone]);

  return (
    <div className={`toast ${toast.tone}`} role="status">
      <div className="toast-text">
        <strong>{toast.title}</strong>
        {toast.body && <span>{toast.body}</span>}
      </div>
      <button
        type="button"
        className="icon-button toast-close"
        aria-label="Dismiss notification"
        onClick={() => onDone(toast.id)}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Full-screen jackpot card: the prize counts up from zero, with confetti. */
function JackpotOverlay({ amount, onClose }: { amount: number; onClose: () => void }) {
  const [shown, setShown] = useState(0);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduced ? 0 : 4000;
    const start = performance.now();
    let frame = 0;
    function tick(now: number) {
      const progress = duration === 0 ? 1 : Math.min(1, (now - start) / duration);
      // Ease out, so the count slows as it reaches the prize.
      setShown(Math.round(amount * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [amount]);

  return (
    <div className="jackpot-overlay" role="dialog" aria-modal="true" aria-labelledby="jackpot-title">
      {Array.from({ length: 36 }, (_, i) => (
        <span
          key={i}
          className="confetti"
          aria-hidden="true"
          style={{
            left: `${(i * 37) % 100}%`,
            animationDelay: `${(i % 9) * 0.2}s`,
            background: ["#f0be5a", "#d99a2b", "#8fc27a", "#e07a5f"][i % 4],
          }}
        />
      ))}
      <div className="jackpot-card">
        <p className="jackpot-kicker">Five diamonds in a row</p>
        <h2 id="jackpot-title">Jackpot!</h2>
        <p className="jackpot-amount" aria-live="polite">TZS {money(shown)}</p>
        <button type="button" className="spin" autoFocus onClick={onClose}>
          Collect
        </button>
      </div>
    </div>
  );
}

function App() {
  const [session, setSession] = useState<Session>();
  const [animatingSession, setAnimatingSession] = useState<Session | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [preview, setPreview] = useState<Board | null>(null);
  const [placeholder] = useState<Board>(generateBoard);
  const [spinning, setSpinning] = useState(false);
  const [stopped, setStopped] = useState<number>(COLS);
  const { bet = BETS[0], speed = "Normal", sound = true, notify = true,
    autoSpins = AUTO_COUNTS[0] } = session ?? {};
  const { balance = 0, history = [],
    totals = { spins: 0, bet: 0, payout: 0, wins: 0 } } = animatingSession ?? session ?? {};
  const board = preview ?? session?.board ?? placeholder;
  const freeSpins = session?.freeSpins ?? 0;
  const game: GameId = session?.game ?? "casino";
  const animalResult: AnimalResult | null = session?.animal.result ?? null;
  const result = spinning ? null : session?.result;
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [paytable, setPaytable] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [autoActive, setAutoActive] = useState(false);
  const [autoLeft, setAutoLeft] = useState(0);
  const [jackpotWin, setJackpotWin] = useState<number | null>(null);
  const [autoOffer, setAutoOffer] = useState<number | null>(null);
  const [animalHighlight, setAnimalHighlight] = useState<number | null>(null);
  const [animalTurn, setAnimalTurn] = useState<WheelTurn>({ deg: 0, ms: 0, ease: "linear" });
  const [animalAutoCount, setAnimalAutoCount] = useState<number>(ANIMAL_AUTO_COUNTS[0]);
  const [animalAutoLeft, setAnimalAutoLeft] = useState(0);
  const [animalAutoActive, setAnimalAutoActive] = useState(false);
  const [animalSpinning, setAnimalSpinning] = useState(false);
  // Selections shown while their saves are still queued. Cleared once every save has settled.
  const [animalDraft, setAnimalDraft] = useState<AnimalStake[] | null>(null);
  const animalSaves = useRef<Promise<unknown>>(Promise.resolve());
  const animalSavesPending = useRef(0);
  const animalStakes: AnimalStake[] = animalDraft ?? session?.animal.stakes ?? [];

  const [sfx] = useState(() => new Sfx(true));
  const timers = useRef<TimerBag>({ current: [] });
  const stoppedRef = useRef(COLS);
  const toastId = useRef(0);
  const spinRef = useRef<(auto?: boolean) => void>(() => {});

  const busy = useRef(false);
  const mounted = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const acceptSession = useCallback((next: Session) => {
    setSession(previous => previous && previous.revision > next.revision ? previous : next);
  }, []);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    const sync = async () => {
      try {
        const next = await sessionStore.load();
        if (active) {
          acceptSession(next);
          setStorageError(false);
        }
      } catch {
        if (active) setStorageError(true);
      }
    };
    const connection = typeof BroadcastChannel === "function" ? new BroadcastChannel("safari-session") : null;
    channel.current = connection;
    connection?.addEventListener("message", sync);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    void sync();
    return () => {
      mounted.current = false;
      active = false;
      channel.current = null;
      connection?.close();
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [acceptSession]);

  useEffect(() => sfx.setEnabled(sound), [sfx, sound]);

  // Stop timers and release the audio context when the component unmounts.
  useEffect(() => {
    const bag = timers.current;
    return () => {
      clearTimers(bag);
      sfx.close();
    };
  }, [sfx]);

  // Space bar spins, unless a focused control should handle the key itself.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.code !== "Space" || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("button, input, select, textarea, a")) return;
      event.preventDefault();
      spinRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Reset confirmation expires after 3 seconds.
  useEffect(() => {
    if (!confirmReset) return;
    const id = window.setTimeout(() => setConfirmReset(false), 3000);
    return () => window.clearTimeout(id);
  }, [confirmReset]);

  // Stable identity: toasts keep their own timers across re-renders.
  const dismissToast = useCallback(
    (id: number) => setToasts(list => list.filter(t => t.id !== id)),
    []
  );

  const pushToast = useCallback((tone: ToastTone, title: string, body?: string) => {
    if (!notify) return;
    toastId.current += 1;
    const id = toastId.current;
    setToasts(list => [...list.slice(-2), { id, tone, title, body }]);
  }, [notify]);

  /** Browser notification when the game is in a background tab. */
  function notifyBackground(title: string, body: string) {
    if (!notify || !document.hidden) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    try {
      new Notification(title, { body, tag: "safari-result", icon: "/images/logo.webp" });
    } catch {
      // Some browsers only allow notifications from a service worker.
    }
  }

  async function updateSession(operation: Promise<{ state: Session; applied: boolean }>) {
    try {
      const update = await operation;
      if (!mounted.current) return;
      acceptSession(update.state);
      setStorageError(false);
      if (update.applied) channel.current?.postMessage("updated");
      return update;
    } catch {
      if (mounted.current) setStorageError(true);
    }
  }

  function savePreferences(patch: Parameters<typeof sessionStore.preferences>[0]) {
    if (session && !storageError) void updateSession(sessionStore.preferences(patch));
  }

  function toggleNotify() {
    const next = !notify;
    if (next && "Notification" in window && Notification.permission === "default") {
      void Notification.requestPermission();
    }
    savePreferences({ notify: next });
  }

  async function spin(auto = false) {
    if (!session || game !== "casino" || storageError || busy.current || (balance < bet && freeSpins === 0) || (!auto && autoActive)) return;

    const wasFree = freeSpins > 0;
    busy.current = true;
    setSpinning(true);
    const update = await updateSession(sessionStore.spin(session.revision));
    if (!update?.applied || !update.state.result) {
      busy.current = false;
      setSpinning(false);
      if (auto) stopAuto();
      if (update) pushToast("info", "Game updated in another tab", "Review the balance and spin again.");
      return;
    }

    clearTimers(timers.current);
    const { board: finalBoard, result: outcome, balance: newBalance, bet: stake } = update.state;
    // Free spins from a paid combo are announced once, when the paid spin lands.
    const awarded = !wasFree && outcome.freeSpins > 0;
    setAnimatingSession({ ...session, balance: newBalance - outcome.total });
    setPreview(board);
    const { spinMs, stagger } = SPEEDS[speed];

    stoppedRef.current = 0;
    setStopped(0);
    sfx.spinStart(spinMs + (COLS - 1) * stagger);

    timers.current.current.push(
      window.setInterval(() => {
        setPreview(previous =>
          (previous ?? finalBoard).map(row =>
            row.map((cell, c) => (c < stoppedRef.current ? cell : randomSymbol()))
          )
        );
      }, 80)
    );

    // Reels stop one by one, left to right.
    for (let c = 0; c < COLS; c++) {
      timers.current.current.push(
        window.setTimeout(() => {
          stoppedRef.current = c + 1;
          setStopped(c + 1);
          setPreview(previous =>
            (previous ?? finalBoard).map((row, r) => row.map((cell, cc) => (cc === c ? finalBoard[r][c] : cell)))
          );
          sfx.reelStop();

          if (c === COLS - 1) {
            clearTimers(timers.current);
            busy.current = false;
            setAnimatingSession(null);
            setPreview(null);
            setSpinning(false);
            announceResult(outcome, stake, newBalance, awarded);
          }
        }, spinMs + c * stagger)
      );
    }
  }

  function announceResult(outcome: Evaluation, stake: number, newBalance: number, awarded: boolean) {
    const big = outcome.total >= stake * 10;
    if (outcome.jackpot) {
      sfx.jackpot();
      setJackpotWin(outcome.total);
      pushToast("gold", `Jackpot: TZS ${money(JACKPOT_PRIZE)}`, "Five diamonds in a row.");
      notifyBackground("Jackpot", `TZS ${money(JACKPOT_PRIZE)} from five diamonds`);
      if (notify) sfx.vibrate([120, 60, 120, 60, 240]);
    } else if (outcome.total > 0) {
      const names = [...new Set(outcome.wins.map(w => w.name))].join(", ");
      if (outcome.combo) {
        sfx.combo();
        pushToast("gold", `Combo: TZS ${money(outcome.total)}`, names);
        notifyBackground("Combo win", `TZS ${money(outcome.total)} from ${names}`);
      } else if (big) {
        sfx.win(outcome.total / stake);
        pushToast("gold", `Big win: TZS ${money(outcome.total)}`, names);
        notifyBackground("Big win", `TZS ${money(outcome.total)} from ${names}`);
      } else {
        sfx.win(outcome.total / stake);
        pushToast("win", `Win: TZS ${money(outcome.total)}`, names);
      }
      if (notify) sfx.vibrate(big || outcome.combo ? [80, 40, 80, 40, 160] : 60);
    } else {
      sfx.loss();
    }

    if (awarded) {
      pushToast("gold", `Combo: ${FREE_SPIN_AWARD} free spins`, "Played automatically. They cost nothing.");
    }

    if (newBalance < BETS[0] && freeSpins === 0) {
      setTimeout(() => sfx.empty(), 400);
      pushToast("warn", "Out of credits", "Reset the demo to play again.");
      notifyBackground("Out of credits", "Reset the demo to keep playing.");
    }
  }

  async function reset() {
    if (!session || storageError || spinning || animalSpinning || busy.current) return;
    if (!confirmReset) {
      setConfirmReset(true);
      pushToast("info", "Tap reset again", "Starts again with TZS 10,000. Expires in 3 seconds.");
      return;
    }
    setConfirmReset(false);
    stopAuto();
    busy.current = true;
    const update = await updateSession(sessionStore.reset(session.revision));
    busy.current = false;
    if (!update?.applied) return;
    pushToast("info", "Credits reset", "Starting again with TZS 10,000.");
  }

  function startAuto() {
    if (!session || storageError || spinning || busy.current) return;
    if (!autoAllowed) {
      pushToast("warn", "Auto spins not allowed", autoAdvice);
      return;
    }
    setConfirmReset(false);
    setAutoLeft(autoSpins);
    setAutoActive(true);
  }

  function chooseGame(next: GameId) {
    if (!session || storageError || spinning || autoActive || animalSpinning || busy.current) return;
    // Casino free spins play out on the Casino screen, so leaving it waits for them.
    if (game === "casino" && freeSpins > 0) return;
    if (next === game) return;
    savePreferences({ game: next });
  }

  /** Saves the stakes in order: a quick second change builds on the first. */
  function saveAnimalStakes(next: AnimalStake[]) {
    setAnimalDraft(next);
    animalSavesPending.current += 1;
    animalSaves.current = animalSaves.current
      .then(() => updateSession(sessionStore.setAnimalStakes(next)))
      .finally(() => {
        animalSavesPending.current -= 1;
        if (animalSavesPending.current === 0) setAnimalDraft(null);
      });
  }

  /** Taps a wheel segment: adds the symbol at the minimum stake, or removes it. */
  /** Taps a wheel segment: adds it at the minimum stake, or removes it. */
  function toggleAnimal(segment: number) {
    if (!session || storageError || animalSpinning || busy.current) return;
    const current = animalStakes;
    if (current.some(stake => stake.segment === segment)) {
      saveAnimalStakes(current.filter(stake => stake.segment !== segment));
      return;
    }
    if (current.length >= MAX_SELECTIONS) {
      pushToast("warn", `Choose up to ${MAX_SELECTIONS}`, "Remove a segment before adding another.");
      return;
    }
    saveAnimalStakes([...current, { segment, amount: MIN_STAKE }]);
  }

  /** Sets one segment's stake. Refuses amounts that the balance cannot cover. */
  function setAnimalAmount(segment: number, amount: number): boolean {
    if (!session || storageError || animalSpinning || busy.current) return false;
    const total = animalStakes.reduce((sum, stake) => sum + stake.amount, 0);
    const current = animalStakes.find(stake => stake.segment === segment)?.amount ?? 0;
    if (total - current + amount > session.balance) return false;
    saveAnimalStakes(animalStakes.map(stake => (stake.segment === segment ? { segment, amount } : stake)));
    return true;
  }

  // Moves the highlight around the wheel, slowing down, and stops on the target segment.
  /** Moves the pointer through the spin schedule, ending on the stored segment. */
  function runAnimalHighlight(target: number, from: number, onDone: () => void) {
    const steps = buildSpinSchedule(from, target);
    setAnimalHighlight(from);
    sfx.wheelSpin(steps.map(step => step.atMs));
    const segmentDeg = 360 / WHEEL_SIZE;
    // The wheel carries a little past the winning segment, then settles back onto it.
    const OVERSHOOT_DEG = segmentDeg * 0.5;
    const SETTLE_AT = 260;
    const SETTLE_MS = 200;
    const winnerDeg = -(from + steps.length) * segmentDeg;
    steps.forEach((step, k) => {
      // Each step turns the wheel one segment, so the pointer segment is the one at the top.
      // The move lasts until the next step; the last one overshoots, then settles.
      const last = k === steps.length - 1;
      const endAt = last ? step.atMs + SETTLE_AT : steps[k + 1].atMs;
      const turn: WheelTurn = {
        deg: -(from + k + 1) * segmentDeg - (last ? OVERSHOOT_DEG : 0),
        ms: endAt - step.atMs,
        ease: last ? "cubic-bezier(0.2, 0.7, 0.4, 1)" : "linear",
      };
      timers.current.current.push(window.setTimeout(() => {
        setAnimalHighlight(step.segment);
        setAnimalTurn(turn);
      }, step.atMs));
    });
    const lastAt = steps[steps.length - 1].atMs;
    timers.current.current.push(window.setTimeout(() => {
      setAnimalTurn({ deg: winnerDeg, ms: SETTLE_MS, ease: "cubic-bezier(0.4, 0, 0.2, 1)" });
    }, lastAt + SETTLE_AT));
    timers.current.current.push(window.setTimeout(onDone, lastAt + SETTLE_AT + SETTLE_MS + 120));
  }

  function announceAnimal(outcome: AnimalResult) {
    const name = animalById(outcome.winner)!.name;
    if (outcome.win && outcome.freeSpins > 0) {
      sfx.animalWin(1, true);
      pushToast("win", `${outcome.freeSpins} free Casino spins`, `${name} landed. Open Casino to play them.`);
      if (notify) sfx.vibrate(60);
    } else if (outcome.win) {
      sfx.animalWin(outcome.payout / outcome.winStake);
      pushToast("win", `Win: TZS ${money(outcome.payout)}`, `${name} landed.`);
      if (notify) sfx.vibrate(60);
    } else {
      sfx.animalLoss();
      pushToast("info", `${name} landed`, "No win this spin.");
    }
  }

  // Stake, draw and payout are committed before the wheel moves. The animation then goes to the stored segment.
  async function spinAnimal() {
    if (!session || storageError || busy.current || animalSpinning || animalSavesPending.current > 0) return;
    const stakes = session.animal.stakes;
    const total = stakes.reduce((sum, stake) => sum + stake.amount, 0);
    if (!stakes.length || session.balance < total) return;
    busy.current = true;
    // Start the wheel from the segment under the pointer now, so nothing jumps when the spin begins.
    setAnimalTurn({ deg: -(session.animal.result?.segment ?? 0) * (360 / WHEEL_SIZE), ms: 0, ease: "linear" });
    setAnimalSpinning(true);
    const update = await updateSession(sessionStore.spinAnimal(session.revision, stakes));
    const outcome = update?.state.animal.result;
    if (!update?.applied || !outcome) {
      busy.current = false;
      setAnimalSpinning(false);
      if (update) pushToast("info", "Game updated in another tab", "Review the balance and spin again.");
      return;
    }
    runAnimalHighlight(outcome.segment, session.animal.result?.segment ?? 0, () => {
      busy.current = false;
      setAnimalSpinning(false);
      announceAnimal(outcome);
    });
  }

  // Animal Spin auto: repeats the current stakes. Waits briefly after each spin settles.
  function startAnimalAuto() {
    const stakes = session?.animal.stakes ?? [];
    const total = stakes.reduce((sum, stake) => sum + stake.amount, 0);
    if (!stakes.length || animalSpinning || busy.current) return;
    if (balance < total) {
      pushToast("warn", "Auto spins not allowed", `Stakes total TZS ${money(total)}, more than your balance.`);
      return;
    }
    setAnimalAutoLeft(animalAutoCount);
    setAnimalAutoActive(true);
  }

  function stopAnimalAuto() {
    setAnimalAutoActive(false);
    setAnimalAutoLeft(0);
  }

  useEffect(() => {
    if (!animalAutoActive || animalSpinning || storageError) return;
    // Wait briefly after each spin settles, then check the run before spinning again.
    const timer = window.setTimeout(() => {
      const stakes = session?.animal.stakes ?? [];
      const total = stakes.reduce((sum, stake) => sum + stake.amount, 0);
      if (animalAutoLeft <= 0) {
        stopAnimalAuto();
        pushToast("info", "Auto spins finished", "The run is complete.");
        return;
      }
      if (!stakes.length || balance < total) {
        stopAnimalAuto();
        pushToast("warn", "Auto stopped", "Not enough credits for the next spin.");
        return;
      }
      setAnimalAutoLeft(n => n - 1);
      void spinAnimal();
    }, 700);
    return () => window.clearTimeout(timer);
    // spinAnimal reads the latest session; this effect re-runs whenever the state it depends on changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animalAutoActive, animalSpinning, animalAutoLeft, balance, session, storageError]);

  function answerAutoOffer(count: number | null) {
    setAutoOffer(null);
    // A run only starts when the balance covers all of its spins.
    if (count === null || balance < count * bet || spinning || busy.current) return;
    setConfirmReset(false);
    setAutoLeft(count);
    setAutoActive(true);
  }

  function stopAuto() {
    setAutoActive(false);
    setAutoLeft(0);
  }

  // Auto spins: once the previous spin has settled, wait briefly, then spin again
  // or stop when the count runs out or the credits can't cover the bet.
  useEffect(() => {
    if (!autoActive || spinning || storageError) return;
    const id = window.setTimeout(() => {
      if (autoLeft <= 0) {
        setAutoActive(false);
        setAutoOffer(autoSpins);
        return;
      }
      if (balance < bet && freeSpins === 0) {
        setAutoActive(false);
        setAutoLeft(0);
        pushToast("warn", "Auto stopped", "Not enough credits for the next bet.");
        return;
      }
      setAutoLeft(n => n - 1);
      spinRef.current(true);
    }, speed === "Turbo" ? 250 : 700);
    return () => window.clearTimeout(id);
  }, [autoActive, spinning, autoLeft, balance, bet, speed, autoSpins, pushToast, storageError, freeSpins]);

  // Free spins play themselves between paid spins, and wait while a jackpot card is open.
  useEffect(() => {
    if (game !== "casino" || autoActive || freeSpins === 0 || spinning || storageError || !session || jackpotWin !== null) return;
    const id = window.setTimeout(() => spinRef.current(true), speed === "Turbo" ? 250 : 900);
    return () => window.clearTimeout(id);
  }, [game, autoActive, freeSpins, spinning, storageError, session, jackpotWin, speed]);

  useEffect(() => {
    spinRef.current = spin;
  });

  const winningCells = new Set(result?.winningCells ?? []);
  const lastPayout = history[0]?.payout ?? 0;
  const net = totals.payout - totals.bet;
  const winRate = totals.spins ? Math.round((totals.wins / totals.spins) * 100) : 0;
  const unavailable = !session || storageError;
  const outOfCredits = balance < bet && freeSpins === 0;
  // Each spin costs one bet, so the balance covers at most this many spins.
  const eligibleSpins = Math.floor(balance / bet);
  const autoCost = autoSpins * bet;
  const autoAllowed = autoSpins <= eligibleSpins && eligibleSpins > 0;
  const autoAdvice =
    autoAllowed
      ? `${autoSpins} spins cost TZS ${money(autoCost)} at TZS ${money(bet)} per spin. Your balance covers up to ${eligibleSpins} ${eligibleSpins === 1 ? "spin" : "spins"} at this bet.`
      : eligibleSpins === 0
        ? `Your balance of TZS ${money(balance)} can't cover a TZS ${money(bet)} bet. Choose a lower bet.`
        : `${autoSpins} spins cost TZS ${money(autoCost)}, more than your TZS ${money(balance)} balance. You can afford up to ${eligibleSpins} ${eligibleSpins === 1 ? "spin" : "spins"} at TZS ${money(bet)} per spin.`;

  function statusText(): string {
    if (storageError) return "Game storage is unavailable. Check site storage and reload to continue.";
    if (!session) return "Loading saved game…";
    if (spinning) return "Spinning…";
    if (autoActive) return `Auto spins left: ${autoLeft}`;
    if (freeSpins > 0) return `Free spin: ${freeSpins} left, no cost`;
    if (result && result.total > 0) {
      return `${result.combo ? "Combo" : "Win"}: TZS ${money(result.total)}`;
    }
    if (result) return outOfCredits ? "No win. Out of credits, so reset to play again." : "No win this spin.";
    if (outOfCredits) return "Out of credits. Reset to keep playing.";
    return "Press Spin or the space bar.";
  }

  return (
    <main className="casino">
      <header className="topbar">
        <img src="/images/logo.webp" alt="African Big Five Casino" className="brand-logo" />
        <div className="tools">
          <button
            type="button"
            className="icon-button"
            aria-label={sound ? "Mute sound effects" : "Unmute sound effects"}
            aria-pressed={sound}
            title={sound ? "Sound on" : "Sound off"}
            disabled={unavailable}
            onClick={() => savePreferences({ sound: !sound })}
          >
            {sound ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={notify ? "Turn off notifications" : "Turn on notifications"}
            aria-pressed={notify}
            title={notify ? "Notifications on" : "Notifications off"}
            disabled={unavailable}
            onClick={toggleNotify}
          >
            {notify ? <Bell aria-hidden="true" /> : <BellOff aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Show paytable"
            aria-expanded={paytable}
            title="Paytable"
            onClick={() => setPaytable(open => !open)}
          >
            <Info aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`icon-button ${confirmReset ? "danger" : ""}`}
            aria-label={confirmReset ? "Confirm reset to 10,000 credits" : "Reset demo credits"}
            title={confirmReset ? "Click again to confirm" : "Reset demo credits"}
            disabled={unavailable || spinning || animalSpinning || animalAutoActive}
            onClick={reset}
          >
            <RotateCcw aria-hidden="true" />
          </button>
        </div>
      </header>

      {autoOffer !== null && (
        <AutoOffer finished={autoOffer} bet={bet} balance={balance} onAnswer={answerAutoOffer} />
      )}
      {jackpotWin !== null && <JackpotOverlay amount={jackpotWin} onClose={() => setJackpotWin(null)} />}
      <div className="toasts" aria-live="polite">
        {toasts.map(toast => (
          <ToastItem key={toast.id} toast={toast} onDone={dismissToast} />
        ))}
      </div>

      <section className="ledger" aria-label="Session">
        <div className="ledger-main">
          <span className="ledger-label">Balance</span>
          <strong className="ledger-balance">TZS {money(balance)}</strong>
        </div>
        <dl className="ledger-side">
          <div>
            <dt>Last payout</dt>
            <dd>TZS {money(lastPayout)}</dd>
          </div>
          <div>
            <dt>Bet</dt>
            <dd>TZS {money(game === "animal" ? animalStakes.reduce((sum, stake) => sum + stake.amount, 0) : bet)}</dd>
          </div>
        </dl>
      </section>

      <nav className="game-switch" aria-label="Choose a game">
        {GAMES.map(id => (
          <button
            key={id}
            type="button"
            className={game === id ? "game-tab selected" : "game-tab"}
            aria-pressed={game === id}
            disabled={unavailable || (game !== id && (spinning || autoActive || animalSpinning || animalAutoActive || (game === "casino" && freeSpins > 0)))}
            onClick={() => chooseGame(id)}
          >
            {id === "casino" ? (freeSpins > 0 ? `Casino · ${freeSpins} free` : "Casino") : "Animal Spin"}
          </button>
        ))}
      </nav>

      {game === "animal" ? (
        <AnimalSpin
          balance={balance}
          stakes={animalStakes}
          result={animalResult}
          highlight={animalSpinning ? animalHighlight : null}
          turn={animalSpinning ? animalTurn : { deg: -(animalResult?.segment ?? 0) * (360 / WHEEL_SIZE), ms: 0, ease: "linear" }}
          spinning={animalSpinning}
          saving={animalDraft !== null}
          locked={unavailable}
          onToggle={toggleAnimal}
          onAmount={setAnimalAmount}
          onSpin={() => void spinAnimal()}
          autoCounts={ANIMAL_AUTO_COUNTS}
          autoCount={animalAutoCount}
          autoActive={animalAutoActive}
          autoLeft={animalAutoLeft}
          autoAllowed={(session?.animal.stakes.length ?? 0) > 0 && animalStakes.reduce((sum, stake) => sum + stake.amount, 0) <= balance}
          onAutoCount={setAnimalAutoCount}
          onAutoStart={startAnimalAuto}
          onAutoStop={stopAnimalAuto}
        />
      ) : (
      <>
      <section className="machine">
        <div className="reels" role="img" aria-label={`Reels: ${board.map(row => row.map(s => s.name).join(", ")).join("; ")}`}>
          {board.flatMap((row, r) =>
            row.map((symbol, c) => {
              const key = `${r}-${c}`;
              const classes = ["symbol"];
              if (spinning && c >= stopped) classes.push("rolling");
              if (!spinning && winningCells.has(key)) classes.push("winner");
              return (
                <div key={key} className={classes.join(" ")}>
                  <img
                    src={`/images/${symbol.id}.webp`}
                    alt=""
                    className="symbol-image"
                    draggable={false}
                  />
                  <span className="symbol-name">{symbol.name}</span>
                </div>
              );
            })
          )}
        </div>

        <p className="result" aria-live="polite">
          {statusText()}
        </p>

        {freeSpins > 0 && (
          <p className="free-spins" role="status">Free spins left: {freeSpins}</p>
        )}

        {result && result.wins.length > 0 && !spinning && (
          <ul className="win-list" aria-label="Winning lines">
            {result.wins.map((win, i) => (
              <li key={i}>
                {win.name}, {win.count} {win.direction === "Horizontal" ? "across" : win.direction === "Diagonal" ? "diagonal" : "down"}: +{money(win.amount)}
              </li>
            ))}
          </ul>
        )}

        <div className="controls">
          <span className="control-label bet-label" id="bet-label">Bet (TZS)</span>
          <div className="choices bet-choices" role="group" aria-labelledby="bet-label">
              {BETS.map(amount => (
                <button
                  type="button"
                  key={amount}
                  disabled={unavailable || spinning || autoActive || amount > balance}
                  aria-pressed={bet === amount}
                  className={bet === amount ? "choice selected" : "choice"}
                  onClick={() => savePreferences({ bet: amount })}
                >
                  {money(amount)}
                </button>
              ))}
          </div>

          <button
            type="button"
            className="spin"
            disabled={!autoActive && (unavailable || spinning || outOfCredits)}
            aria-label={autoActive ? "Stop auto spins" : spinning ? "Spinning" : `Spin for TZS ${money(bet)}`}
            onClick={autoActive ? stopAuto : () => spin()}
          >
            {autoActive ? "Stop" : spinning ? "Wait" : "Spin"}
          </button>

          <span className="control-label speed-label" id="speed-label">Speed</span>
          <div className="choices speed-choices" role="group" aria-labelledby="speed-label">
              {SPEED_NAMES.map(name => (
                <button
                  type="button"
                  key={name}
                  disabled={unavailable || spinning || autoActive}
                  aria-pressed={speed === name}
                  className={speed === name ? "choice selected" : "choice"}
                  onClick={() => savePreferences({ speed: name })}
                >
                  {name}
                </button>
              ))}
          </div>
        </div>

        <div className="auto" role="group" aria-labelledby="auto-label">
          <span className="control-label" id="auto-label">Auto spins</span>
          <div className="choices">
            {AUTO_COUNTS.map(count => (
              <button
                type="button"
                key={count}
                disabled={unavailable || autoActive || count > eligibleSpins}
                aria-pressed={autoSpins === count}
                className={autoSpins === count ? "choice selected" : "choice"}
                onClick={() => savePreferences({ autoSpins: count })}
              >
                {count}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={autoActive ? "choice auto-toggle selected" : "choice auto-toggle"}
            aria-pressed={autoActive}
            disabled={!autoActive && (unavailable || spinning || outOfCredits || !autoAllowed)}
            onClick={autoActive ? stopAuto : startAuto}
          >
            {autoActive ? `Stop auto (${autoLeft} left)` : "Auto"}
          </button>
          {!autoActive && (
            <p className={autoAllowed ? "auto-advice" : "auto-advice denied"} role="status">
              {autoAdvice}
            </p>
          )}
        </div>
      </section>

      {paytable && (
        <section className="panel" aria-labelledby="paytable-heading">
          <h2 id="paytable-heading">Paytable</h2>
          <p className="panel-note">
            Three or more matching symbols in a continuous horizontal, vertical or diagonal line pay once per line.
            A combo means both directions win on the same spin. Their payouts add together, even if
            they share a symbol. A combo also awards {FREE_SPIN_AWARD} free spins, which cost nothing.
            Five diamonds in one row win the jackpot of TZS {money(JACKPOT_PRIZE)}, whatever your bet.
          </p>
          <table className="paytable">
            <thead>
              <tr>
                <th scope="col">Animal</th>
                <th scope="col">3 in a row</th>
                <th scope="col">4 in a row</th>
                <th scope="col">5 in a row</th>
              </tr>
            </thead>
            <tbody>
              {SYMBOLS.map(s => (
                <tr key={s.id}>
                  <th scope="row">
                    <img src={`/images/${s.id}.webp`} alt="" className="paytable-image" />
                    {s.name}
                  </th>
                  {[3, 4, 5].map(count => <td key={count}>{Number((s.payout * multiplierFor(count) * PAYOUT_SCALE).toFixed(2))}× bet</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <details className="panel history-panel">
        <summary>Spin history</summary>

        <dl className="history-summary">
          <div>
            <dt>Spins</dt>
            <dd>{totals.spins}</dd>
          </div>
          <div>
            <dt>Win rate</dt>
            <dd>{winRate}%</dd>
          </div>
          <div>
            <dt>Total bet</dt>
            <dd>{money(totals.bet)}</dd>
          </div>
          <div>
            <dt>Net</dt>
            <dd className={net > 0 ? "profit" : net < 0 ? "loss" : "even"}>
              {net > 0 ? "+" : ""}
              {money(net)}
            </dd>
          </div>
        </dl>

        <div className="history-scroll">
          <table className="history-table">
            <thead>
              <tr>
                <th scope="col">Round</th>
                <th scope="col">Bet</th>
                <th scope="col">Payout</th>
                <th scope="col">Net</th>
                <th scope="col">Result</th>
              </tr>
            </thead>
            <tbody>
              {history.map(entry => (
                <tr key={entry.round}>
                  <td>#{String(entry.round).padStart(3, "0")}</td>
                  <td>{money(entry.bet)}</td>
                  <td>{money(entry.payout)}</td>
                  <td className={entry.net > 0 ? "profit" : entry.net < 0 ? "loss" : "even"}>
                    {entry.net > 0 ? "+" : ""}
                    {money(entry.net)}
                  </td>
                  <td>{entry.combo ? "Combo" : entry.net > 0 ? "Win" : entry.net < 0 ? "Loss" : "Even"}</td>
                </tr>
              ))}
              {history.length === 0 && (
                <tr>
                  <td colSpan={5} className="empty-history">
                    No spins yet. Your results will appear here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </details>

      </>
      )}

      <footer className="site-footer">Developed by PlayGo Tanzania</footer>
    </main>
  );
}

export default App;
