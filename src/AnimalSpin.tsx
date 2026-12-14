import { useState, type CSSProperties } from "react";
import {
  MAX_SELECTIONS,
  MAX_STAKE,
  MIN_STAKE,
  WHEEL,
  WHEEL_SIZE,
  animalById,
  segmentAnimal,
  segmentPayout,
  type AnimalStake,
} from "./engine/animal";
import type { AnimalResult } from "./engine/session";

const money = (value: number) => value.toLocaleString("en-US");

/** How the wheel is turned: its angle, and the time and easing of the move to it. */
export interface WheelTurn {
  deg: number;
  ms: number;
  ease: string;
}
const QUICK_ADDS = [100, 300, 500, 1000] as const;

interface AnimalSpinProps {
  balance: number;
  stakes: AnimalStake[];
  result: AnimalResult | null;
  /** Segment under the pointer: the moving highlight while spinning, else the stored result. */
  highlight: number | null;
  /** Wheel angle. Segment n sits under the pointer when the angle is -n × segment size. */
  turn: WheelTurn;
  spinning: boolean;
  /** True while a stake change is still being saved. */
  saving: boolean;
  locked: boolean;
  onToggle: (segment: number) => void;
  /** Sets one segment's stake. The caller saves it and checks the balance. */
  onAmount: (segment: number, amount: number) => boolean;
  onSpin: () => void;
  autoCounts: readonly number[];
  autoCount: number;
  autoActive: boolean;
  autoLeft: number;
  autoAllowed: boolean;
  onAutoCount: (count: number) => void;
  onAutoStart: () => void;
  onAutoStop: () => void;
}

/** One selected segment: its stake box, quick adds and remove button. */
function StakeRow({
  stake,
  onAmount,
  onRemove,
  disabled,
  balance,
  total,
}: {
  stake: AnimalStake;
  onAmount: (segment: number, amount: number) => boolean;
  onRemove: (segment: number) => void;
  disabled: boolean;
  balance: number;
  total: number;
}) {
  const animal = segmentAnimal(stake.segment);
  const label = `${animal.name} (segment ${stake.segment + 1})`;
  const [text, setText] = useState(String(stake.amount));
  const [error, setError] = useState<string | null>(null);

  function commit(value: number) {
    if (!Number.isSafeInteger(value) || value < MIN_STAKE || value > MAX_STAKE) {
      setError(`Enter a whole number from ${money(MIN_STAKE)} to ${money(MAX_STAKE)}.`);
      return;
    }
    const newTotal = total - stake.amount + value;
    if (newTotal > balance) {
      setError(`Not enough credits. Your balance is TZS ${money(balance)}.`);
      return;
    }
    setError(null);
    onAmount(stake.segment, value);
  }

  return (
    <li className="stake-row">
      <div className="stake-head">
        <strong>{label}</strong>
        <button type="button" className="stake-remove" disabled={disabled} onClick={() => onRemove(stake.segment)} aria-label={`Remove ${label}`}>
          ×
        </button>
      </div>
      <div className="stake-input">
        <label htmlFor={`stake-${stake.segment}`}>TZS</label>
        <input
          id={`stake-${stake.segment}`}
          type="text"
          inputMode="numeric"
          disabled={disabled}
          value={text}
          onChange={event => setText(event.target.value.replace(/[^0-9]/g, ""))}
          onBlur={() => {
            setText(String(stake.amount));
            setError(null);
          }}
          onKeyDown={event => {
            if (event.key === "Enter") commit(Number(text));
          }}
          onFocus={event => event.target.select()}
        />
        <button type="button" disabled={disabled} className="stake-apply" onMouseDown={event => event.preventDefault()} onClick={() => commit(Number(text))}>
          Set
        </button>
      </div>
      <div className="stake-quick" role="group" aria-label={`Add to ${label}`}>
        {QUICK_ADDS.map(add => (
          <button type="button" key={add} disabled={disabled} onClick={() => commit(stake.amount + add)}>
            +{money(add)}
          </button>
        ))}
      </div>
      {error && <p className="stake-error" role="alert">{error}</p>}
    </li>
  );
}

/** Circular wheel for Animal Spin. Tap segments to choose, then set each stake. */
export function AnimalSpin({
  balance,
  stakes,
  result,
  highlight,
  turn,
  spinning,
  saving,
  locked,
  onToggle,
  onAmount,
  onSpin,
  autoCounts,
  autoCount,
  autoActive,
  autoLeft,
  autoAllowed,
  onAutoCount,
  onAutoStart,
  onAutoStop,
}: AnimalSpinProps) {
  const total = stakes.reduce((sum, stake) => sum + stake.amount, 0);
  const pickLocked = locked || spinning || saving || autoActive;
  const canSpin = !locked && !spinning && !saving && !autoActive && stakes.length > 0 && balance >= total;
  const segmentDeg = 360 / WHEEL_SIZE;
  const chosen = new Set(stakes.map(stake => stake.segment));

  // One summary line for all stakes: only one segment can land, so show the range it could pay.
  const cashPayouts = stakes
    .filter(stake => segmentAnimal(stake.segment).freeSpins === 0)
    .map(stake => segmentPayout(stake.segment, stake.amount));
  const hasFree = stakes.some(stake => segmentAnimal(stake.segment).freeSpins > 0);
  const low = cashPayouts.length ? Math.min(...cashPayouts) : 0;
  const high = cashPayouts.length ? Math.max(...cashPayouts) : 0;
  let winText = "";
  if (stakes.length) {
    const parts: string[] = [];
    if (cashPayouts.length) {
      parts.push(low === high ? `Pays TZS ${money(low)} if it lands` : `Pays TZS ${money(low)} to TZS ${money(high)} if it lands`);
    }
    if (hasFree) parts.push("Free segments give 5 Casino spins");
    winText = parts.join(". ");
  }

  // Alternate two background tones around the ring.
  const ring = Array.from({ length: WHEEL_SIZE }, (_, i) =>
    `${i % 2 === 0 ? "var(--ink-raised)" : "var(--ink-sunk)"} ${i * segmentDeg}deg ${(i + 1) * segmentDeg}deg`
  ).join(", ");

  let resultText = "Tap segments to choose, set each stake, then press Spin.";
  if (spinning) resultText = "Spinning…";
  else if (result) {
    const landed = animalById(result.winner)!.name;
    if (result.win && result.freeSpins > 0) {
      resultText = `${landed} landed. ${result.freeSpins} free Casino spins added. Open Casino to play them.`;
    } else if (result.win) {
      resultText = `${landed} landed. You win TZS ${money(result.payout)}.`;
    } else {
      resultText = `${landed} landed. No win this spin.`;
    }
  }

  return (
    <section className="animal-game" aria-label="Animal Spin">
      <div className="animal-stage">
      <div className="wheel-wrap">
        <div className="wheel-pointer" aria-hidden="true" />
        <div
          className="wheel"
          style={{
            background: `conic-gradient(from -${segmentDeg / 2}deg, ${ring})`,
            "--seg-deg": `${segmentDeg}deg`,
            transform: `rotate(${turn.deg}deg)`,
            transition: `transform ${turn.ms}ms ${turn.ease}`,
          } as CSSProperties}
        >
          {WHEEL.map((_, i) => {
            const animal = segmentAnimal(i);
            const isActive = highlight === i;
            const isSelected = chosen.has(i);
            const classes = ["wheel-img", isActive ? "active" : "", isSelected ? "selected" : ""].filter(Boolean).join(" ");
            return (
              <div key={i} className="wheel-seg" style={{ "--i": i } as CSSProperties}>
                <button
                  type="button"
                  className={classes}
                  aria-label={`${animal.name}, segment ${i + 1}, ${animal.freeSpins > 0 ? `${animal.freeSpins} free spins` : `pays ${animal.multiplier}×`}`}
                  aria-pressed={isSelected}
                  disabled={pickLocked}
                  onClick={() => onToggle(i)}
                >
                  {animal.freeSpins > 0 ? (
                    <span className="wheel-free" aria-hidden="true">Free</span>
                  ) : (
                    <img src={`/images/${animal.id}.webp`} alt="" draggable={false} />
                  )}
                </button>
              </div>
            );
          })}
          <div
            className="wheel-center"
            aria-live="polite"
            style={{
              // Counter-turn so the centre label stays upright while the wheel moves.
              transform: `translate(-50%, -50%) rotate(${-turn.deg}deg)`,
              transition: `transform ${turn.ms}ms ${turn.ease}`,
            }}
          >
            {spinning ? "Spinning" : result ? animalById(result.winner)!.name : "Animal Spin"}
          </div>
        </div>
      </div>

        <div className="animal-actions">
                  <button
          type="button"
          className="spin animal-spin"
          disabled={!canSpin}
          aria-label={spinning ? "Spinning" : `Spin Animal Spin for TZS ${money(total)}`}
          onClick={onSpin}
        >
          {spinning ? "Wait" : "Spin"}
        </button>

        {winText && !spinning && <p className="stake-pays animal-win">{winText}</p>}
        <div className="auto" role="group" aria-labelledby="animal-auto-label">
          <span className="control-label" id="animal-auto-label">Auto spins</span>
          <div className="auto-counts">
            {autoCounts.map(count => (
              <button
                key={count}
                type="button"
                disabled={locked || autoActive}
                aria-pressed={autoCount === count}
                className={autoCount === count ? "choice selected" : "choice"}
                onClick={() => onAutoCount(count)}
              >
                {count}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={autoActive ? "choice auto-toggle selected" : "choice auto-toggle"}
            aria-pressed={autoActive}
            disabled={!autoActive && (locked || spinning || saving || !autoAllowed)}
            onClick={autoActive ? onAutoStop : onAutoStart}
          >
            {autoActive ? `Stop auto (${autoLeft} left)` : "Auto"}
          </button>
          {!autoActive && (
            <p className="stake-pays">
              {autoCount} spins cost TZS {money(autoCount * total)}. {autoAllowed ? "" : "Stakes need more balance than you have."}
            </p>
          )}
        </div>

        <p className="result animal-result" role="status">{resultText}</p>
        </div>
      </div>

      <div className="animal-controls">
        <p className="segment-count" aria-live="polite">
          Segments {stakes.length}/{MAX_SELECTIONS} · {MAX_SELECTIONS - stakes.length} remaining
        </p>
        {stakes.length === 0 ? (
          <p className="stake-empty">No segments chosen. Tap a segment on the wheel.</p>
        ) : (
          <ul className="stake-list" aria-label="Your stakes">
            {stakes.map(stake => (
              <StakeRow
                key={`${stake.segment}:${stake.amount}`}
                stake={stake}
                disabled={pickLocked}
                balance={balance}
                total={total}
                onAmount={onAmount}
                onRemove={onToggle}
              />
            ))}
          </ul>
        )}

        <div className="stake-total" aria-live="polite">
          <span>Total stake</span>
          <strong>TZS {money(total)}</strong>
        </div>
        {total > balance && (
          <p className="animal-warning">Stakes total more than your balance of TZS {money(balance)}.</p>
        )}


      </div>
    </section>
  );
}
