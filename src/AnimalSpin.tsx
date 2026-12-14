import { useState, type CSSProperties } from "react";
import { WHEEL, WHEEL_SIZE, animalById, animalPayout, type AnimalId, type AnimalStake, MAX_STAKE, MIN_STAKE } from "./engine/animal";
import type { AnimalResult } from "./engine/session";

const money = (value: number) => value.toLocaleString("en-US");
const QUICK_ADDS = [100, 300, 500, 1000] as const;

interface AnimalSpinProps {
  balance: number;
  stakes: AnimalStake[];
  result: AnimalResult | null;
  /** Segment under the pointer: the moving highlight while spinning, else the stored result. */
  highlight: number | null;
  spinning: boolean;
  /** True while a stake change is still being saved. */
  saving: boolean;
  locked: boolean;
  onToggle: (id: AnimalId) => void;
  /** Sets one symbol's stake. The caller saves it and checks the balance. */
  onAmount: (id: AnimalId, amount: number) => boolean;
  onSpin: () => void;
}

/** What a stake on this symbol pays if it lands, for the stake row. */
function payText(id: AnimalId, amount: number): string {
  const animal = animalById(id)!;
  if (animal.freeSpins > 0) return `${animal.freeSpins} free Casino spins if it lands`;
  return `Pays TZS ${money(animalPayout(id, amount))} if it lands`;
}

/** One selected symbol: its stake box, quick adds and remove button. */
function StakeRow({
  stake,
  onAmount,
  onRemove,
  disabled,
  balance,
  total,
}: {
  stake: AnimalStake;
  onAmount: (id: AnimalId, amount: number) => boolean;
  onRemove: (id: AnimalId) => void;
  disabled: boolean;
  balance: number;
  total: number;
}) {
  const animal = animalById(stake.id)!;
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
    onAmount(stake.id, value);
  }

  return (
    <li className="stake-row">
      <div className="stake-head">
        <strong>{animal.name}</strong>
        <button type="button" className="stake-remove" disabled={disabled} onClick={() => onRemove(stake.id)} aria-label={`Remove ${animal.name}`}>
          ×
        </button>
      </div>
      <div className="stake-input">
        <label htmlFor={`stake-${stake.id}`}>TZS</label>
        <input
          id={`stake-${stake.id}`}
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
      <div className="stake-quick" role="group" aria-label={`Add to ${animal.name}`}>
        {QUICK_ADDS.map(add => (
          <button
            type="button"
            key={add}
            disabled={disabled}
            onClick={() => commit(stake.amount + add)}
          >
            +{money(add)}
          </button>
        ))}
      </div>
      <p className="stake-pays">{payText(stake.id, stake.amount)}</p>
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
  spinning,
  saving,
  locked,
  onToggle,
  onAmount,
  onSpin,
}: AnimalSpinProps) {
  const total = stakes.reduce((sum, stake) => sum + stake.amount, 0);
  const pickLocked = locked || spinning || saving;
  const canSpin = !locked && !spinning && !saving && stakes.length > 0 && balance >= total;
  const segmentDeg = 360 / WHEEL_SIZE;

  // Alternate two background tones around the ring.
  const ring = Array.from({ length: WHEEL_SIZE }, (_, i) =>
    `${i % 2 === 0 ? "var(--ink-raised)" : "var(--ink-sunk)"} ${i * segmentDeg}deg ${(i + 1) * segmentDeg}deg`
  ).join(", ");

  let resultText = "Tap segments to choose, set each stake, then press Spin.";
  if (spinning) resultText = "Spinning…";
  else if (result) {
    const landed = animalById(result.winner)!;
    if (result.win && result.freeSpins > 0) {
      resultText = `${landed.name} landed. ${result.freeSpins} free Casino spins added. Open Casino to play them.`;
    } else if (result.win) {
      resultText = `${landed.name} landed. You win TZS ${money(result.payout)}.`;
    } else {
      resultText = `${landed.name} landed. No win this spin.`;
    }
  }

  const selectedIds = new Set(stakes.map(stake => stake.id));

  return (
    <section className="animal-game" aria-label="Animal Spin">
      <div className="wheel-wrap">
        <div className="wheel-pointer" aria-hidden="true" />
        <div
          className="wheel"
          style={{ background: `conic-gradient(from -${segmentDeg / 2}deg, ${ring})`, "--seg-deg": `${segmentDeg}deg` } as CSSProperties}
        >
          {WHEEL.map((id, i) => {
            const animal = animalById(id)!;
            const isActive = highlight === i;
            const isSelected = selectedIds.has(id);
            const classes = ["wheel-img", isActive ? "active" : "", isSelected ? "selected" : ""].filter(Boolean).join(" ");
            return (
              <div key={i} className="wheel-seg" style={{ "--i": i } as CSSProperties}>
                <button
                  type="button"
                  className={classes}
                  aria-label={`${animal.name}, ${animal.freeSpins > 0 ? `${animal.freeSpins} free spins` : `pays ${animal.multiplier}×`}`}
                  aria-pressed={isSelected}
                  disabled={pickLocked}
                  onClick={() => onToggle(id)}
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
          <div className="wheel-center" aria-live="polite">
            {spinning ? "Spinning" : result ? animalById(result.winner)!.name : "Animal Spin"}
          </div>
        </div>
      </div>

      <div className="animal-controls">
        {stakes.length === 0 ? (
          <p className="stake-empty">No symbols chosen. Tap a segment on the wheel.</p>
        ) : (
          <ul className="stake-list" aria-label="Your stakes">
            {stakes.map(stake => (
              <StakeRow
                key={`${stake.id}:${stake.amount}`}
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

        <button
          type="button"
          className="spin animal-spin"
          disabled={!canSpin}
          aria-label={spinning ? "Spinning" : `Spin Animal Spin for TZS ${money(total)}`}
          onClick={onSpin}
        >
          {spinning ? "Wait" : "Spin"}
        </button>

        <p className="result animal-result" role="status">{resultText}</p>
      </div>
    </section>
  );
}
