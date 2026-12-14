import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2, VolumeX, Bell, BellOff, RotateCcw, Info, X } from "lucide-react";
import {
  COLS,
  SYMBOLS,
  evaluateBoard,
  generateBoard,
  randomSymbol,
  type Board,
  type Evaluation,
} from "./engine/game";
import { Sfx } from "./sound";
import "./App.css";

const STORAGE_KEY = "safari-balance";
const SOUND_KEY = "safari-sound";
const NOTIFY_KEY = "safari-notify";
const START_BALANCE = 10000;
const BETS = [100, 200, 500, 1000, 2000] as const;
const HISTORY_LIMIT = 50;
const TOAST_MS = 3500;

const SPEEDS = {
  Normal: { spinMs: 900, stagger: 220 },
  Quick: { spinMs: 450, stagger: 90 },
  Turbo: { spinMs: 150, stagger: 25 },
} as const;
type Speed = keyof typeof SPEEDS;
const SPEED_NAMES = Object.keys(SPEEDS) as Speed[];
const AUTO_COUNTS = [10, 25, 50, 100] as const;

interface HistoryEntry {
  round: number;
  bet: number;
  payout: number;
  net: number;
  combo: boolean;
}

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

function loadBalance(): number {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    const value = saved === null ? START_BALANCE : Number(saved);
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : START_BALANCE;
  } catch {
    return START_BALANCE;
  }
}

function persistBalance(value: number) {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(value));
  } catch {
    // Storage unavailable (private mode, quota): the session still works.
  }
}

function loadFlag(key: string, fallback: boolean): boolean {
  try {
    const saved = window.localStorage.getItem(key);
    return saved === null ? fallback : saved === "on";
  } catch {
    return fallback;
  }
}

function saveFlag(key: string, on: boolean) {
  try {
    window.localStorage.setItem(key, on ? "on" : "off");
  } catch {
    // Preference simply won't persist.
  }
}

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

function App() {
  const [balance, setBalance] = useState(loadBalance);
  const [board, setBoard] = useState<Board>(generateBoard);
  const [bet, setBet] = useState<number>(BETS[0]);
  const [speed, setSpeed] = useState<Speed>("Normal");
  const [spinning, setSpinning] = useState(false);
  const [stopped, setStopped] = useState<number>(COLS);
  const [result, setResult] = useState<Evaluation | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [sound, setSound] = useState(() => loadFlag(SOUND_KEY, true));
  const [notify, setNotify] = useState(() => loadFlag(NOTIFY_KEY, true));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [paytable, setPaytable] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [autoSpins, setAutoSpins] = useState<number>(AUTO_COUNTS[0]);
  const [autoActive, setAutoActive] = useState(false);
  const [autoLeft, setAutoLeft] = useState(0);

  const [sfx] = useState(() => new Sfx(loadFlag(SOUND_KEY, true)));
  const timers = useRef<TimerBag>({ current: [] });
  const stoppedRef = useRef(COLS);
  const toastId = useRef(0);
  const spinRef = useRef<(auto?: boolean) => void>(() => {});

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

  function toggleSound() {
    const next = !sound;
    setSound(next);
    sfx.setEnabled(next);
    saveFlag(SOUND_KEY, next);
  }

  function toggleNotify() {
    const next = !notify;
    setNotify(next);
    saveFlag(NOTIFY_KEY, next);
    if (next && "Notification" in window && Notification.permission === "default") {
      void Notification.requestPermission();
    }
  }

  function commitBalance(value: number) {
    setBalance(value);
    persistBalance(value);
  }

  function spin(auto = false) {
    // Manual spins are blocked while auto spins run, so the count stays accurate.
    if (spinning || balance < bet || (!auto && autoActive)) return;

    clearTimers(timers.current);

    const stake = bet;
    const finalBoard = generateBoard();
    const outcome = evaluateBoard(finalBoard, stake);
    const remaining = balance - stake;
    const { spinMs, stagger } = SPEEDS[speed];

    stoppedRef.current = 0;
    setStopped(0);
    setSpinning(true);
    setResult(null);
    // Bet is taken from the in-memory balance; storage is only written on settle,
    // so a refresh mid-spin refunds the stake instead of losing it.
    setBalance(remaining);
    sfx.spinStart(spinMs + (COLS - 1) * stagger);

    timers.current.current.push(
      window.setInterval(() => {
        setBoard(previous =>
          previous.map(row =>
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
          setBoard(previous =>
            previous.map((row, r) => row.map((cell, cc) => (cc === c ? finalBoard[r][c] : cell)))
          );
          sfx.reelStop();

          if (c === COLS - 1) {
            clearTimers(timers.current);
            settle(outcome, stake, remaining);
          }
        }, spinMs + c * stagger)
      );
    }
  }

  function settle(outcome: Evaluation, stake: number, remaining: number) {
    setResult(outcome);
    setSpinning(false);
    const newBalance = remaining + outcome.total;
    commitBalance(newBalance);
    setHistory(previous => [
      {
        round: (previous[0]?.round ?? 0) + 1,
        bet: stake,
        payout: outcome.total,
        net: outcome.total - stake,
        combo: outcome.combo,
      },
      ...previous,
    ].slice(0, HISTORY_LIMIT));

    const big = outcome.total >= stake * 10;
    if (outcome.total > 0) {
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

    if (newBalance < BETS[0]) {
      setTimeout(() => sfx.empty(), 400);
      pushToast("warn", "Out of credits", "Reset the demo to play again.");
      notifyBackground("Out of credits", "Reset the demo to keep playing.");
    }
  }

  function reset() {
    if (spinning) return;
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    clearTimers(timers.current);
    commitBalance(START_BALANCE);
    setAutoActive(false);
    setAutoLeft(0);
    setResult(null);
    setHistory([]);
    setBoard(generateBoard());
    setStopped(COLS);
    pushToast("info", "Credits reset", "Starting again with TZS 10,000.");
  }

  function startAuto() {
    if (spinning) return;
    if (!autoAllowed) {
      pushToast("warn", "Auto spins not allowed", autoAdvice);
      return;
    }
    setConfirmReset(false);
    setAutoLeft(autoSpins);
    setAutoActive(true);
  }

  function stopAuto() {
    setAutoActive(false);
    setAutoLeft(0);
  }

  // Auto spins: once the previous spin has settled, wait briefly, then spin again
  // or stop when the count runs out or the credits can't cover the bet.
  useEffect(() => {
    if (!autoActive || spinning) return;
    const id = window.setTimeout(() => {
      if (autoLeft <= 0) {
        setAutoActive(false);
        pushToast("info", "Auto spins finished", `${autoSpins} spins played.`);
        return;
      }
      if (balance < bet) {
        setAutoActive(false);
        setAutoLeft(0);
        pushToast("warn", "Auto stopped", "Not enough credits for the next bet.");
        return;
      }
      setAutoLeft(n => n - 1);
      spinRef.current(true);
    }, speed === "Turbo" ? 250 : 700);
    return () => window.clearTimeout(id);
  }, [autoActive, spinning, autoLeft, balance, bet, speed, autoSpins, pushToast]);

  useEffect(() => {
    spinRef.current = spin;
  });

  const winningCells = new Set(result?.winningCells ?? []);
  const lastPayout = history[0]?.payout ?? 0;
  const totals = history.reduce(
    (acc, entry) => ({
      bet: acc.bet + entry.bet,
      payout: acc.payout + entry.payout,
      wins: acc.wins + (entry.payout > 0 ? 1 : 0),
    }),
    { bet: 0, payout: 0, wins: 0 }
  );
  const net = totals.payout - totals.bet;
  const winRate = history.length ? Math.round((totals.wins / history.length) * 100) : 0;
  const outOfCredits = balance < bet;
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
    if (spinning) return "Spinning…";
    if (autoActive) return `Auto spins left: ${autoLeft}`;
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
            onClick={toggleSound}
          >
            {sound ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={notify ? "Turn off notifications" : "Turn on notifications"}
            aria-pressed={notify}
            title={notify ? "Notifications on" : "Notifications off"}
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
            disabled={spinning}
            onClick={reset}
          >
            <RotateCcw aria-hidden="true" />
          </button>
        </div>
      </header>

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
            <dd>TZS {money(bet)}</dd>
          </div>
        </dl>
      </section>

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

        {result && result.wins.length > 0 && !spinning && (
          <ul className="win-list" aria-label="Winning lines">
            {result.wins.map((win, i) => (
              <li key={i}>
                {win.name}, {win.count} {win.direction === "Horizontal" ? "across" : "down"}: +{money(win.amount)}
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
                  disabled={spinning || autoActive || amount > balance}
                  aria-pressed={bet === amount}
                  className={bet === amount ? "choice selected" : "choice"}
                  onClick={() => setBet(amount)}
                >
                  {money(amount)}
                </button>
              ))}
          </div>

          <button
            type="button"
            className="spin"
            disabled={!autoActive && (spinning || outOfCredits)}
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
                  disabled={spinning || autoActive}
                  aria-pressed={speed === name}
                  className={speed === name ? "choice selected" : "choice"}
                  onClick={() => setSpeed(name)}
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
                disabled={autoActive || count > eligibleSpins}
                aria-pressed={autoSpins === count}
                className={autoSpins === count ? "choice selected" : "choice"}
                onClick={() => setAutoSpins(count)}
              >
                {count}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={autoActive ? "choice auto-toggle selected" : "choice auto-toggle"}
            aria-pressed={autoActive}
            disabled={!autoActive && (spinning || outOfCredits || !autoAllowed)}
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
            Payouts are multiples of your bet. Horizontal and vertical wins add together.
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
                  <td>{s.payout}× bet</td>
                  <td>{s.payout * 2}× bet</td>
                  <td>{s.payout * 5}× bet</td>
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
            <dd>{history.length}</dd>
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

      <footer className="site-footer">Developed by PlayGo Tanzania</footer>
    </main>
  );
}

export default App;
