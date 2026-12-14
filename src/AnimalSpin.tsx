import type { CSSProperties } from "react";
import { ANIMALS, WHEEL, WHEEL_SIZE, animalById, animalPayout, type AnimalId } from "./engine/animal";
import { BETS, type AnimalResult } from "./engine/session";

const money = (value: number) => value.toLocaleString("en-US");

interface AnimalSpinProps {
  balance: number;
  bet: number;
  selections: AnimalId[];
  result: AnimalResult | null;
  /** Segment under the pointer: the moving highlight while spinning, else the stored result. */
  highlight: number | null;
  spinning: boolean;
  /** True while a selection change is still being saved. */
  saving: boolean;
  locked: boolean;
  onToggle: (id: AnimalId) => void;
  onBet: (amount: (typeof BETS)[number]) => void;
  onSpin: () => void;
}

/** Circular wheel and animal choices for Animal Spin. Results come from the saved game. */
export function AnimalSpin({
  balance,
  bet,
  selections,
  result,
  highlight,
  spinning,
  saving,
  locked,
  onToggle,
  onBet,
  onSpin,
}: AnimalSpinProps) {
  const stake = selections.length * bet;
  const canSpin = !locked && !spinning && !saving && selections.length > 0 && balance >= stake;
  const selectedNames = selections.map(id => animalById(id)!.name);

  // Alternate two background tones around the ring; each segment is 360 / WHEEL_SIZE degrees.
  const segmentDeg = 360 / WHEEL_SIZE;
  const ring = Array.from({ length: WHEEL_SIZE }, (_, i) =>
    `${i % 2 === 0 ? "var(--ink-raised)" : "var(--ink-sunk)"} ${i * segmentDeg}deg ${(i + 1) * segmentDeg}deg`
  ).join(", ");

  let resultText = "Choose one or more animals, then press Spin.";
  if (spinning) resultText = "Spinning…";
  else if (result) {
    const winner = animalById(result.winner)!.name;
    resultText = result.win
      ? `${winner} landed. You win TZS ${money(result.payout)}.`
      : `${winner} landed. No win this spin.`;
  }

  return (
    <section className="animal-game" aria-label="Animal Spin">
      <div className="wheel-wrap">
        <div className="wheel-pointer" aria-hidden="true" />
        <div className="wheel" style={{ background: `conic-gradient(from -${segmentDeg / 2}deg, ${ring})` }}>
          {WHEEL.map((id, i) => {
            const animal = animalById(id)!;
            const isActive = highlight === i;
            const isSelected = selections.includes(id);
            return (
              <div
                key={i}
                className="wheel-seg"
                style={{ "--i": i } as CSSProperties}
              >
                <img
                  src={`/images/${animal.id}.webp`}
                  alt=""
                  draggable={false}
                  className={[
                    "wheel-img",
                    isActive ? "active" : "",
                    isSelected ? "selected" : "",
                  ].filter(Boolean).join(" ")}
                />
              </div>
            );
          })}
          <div className="wheel-center" aria-live="polite">
            {spinning ? "Spinning" : result ? animalById(result.winner)!.name : "Animal Spin"}
          </div>
        </div>
      </div>

      <div className="animal-controls">
        <p className="control-label" id="animal-label">Choose animals</p>
        <div className="animal-choices" role="group" aria-labelledby="animal-label">
          {ANIMALS.map(animal => {
            const selected = selections.includes(animal.id);
            return (
              <button
                type="button"
                key={animal.id}
                className={selected ? "animal-choice selected" : "animal-choice"}
                aria-pressed={selected}
                disabled={locked || spinning}
                onClick={() => onToggle(animal.id)}
              >
                <img src={`/images/${animal.id}.webp`} alt="" draggable={false} />
                <strong>{animal.name}</strong>
                <span>Pays {animal.multiplier}×</span>
              </button>
            );
          })}
        </div>

        <div className="animal-summary" aria-live="polite">
          <p>
            <span>Selected</span>
            <strong>{selectedNames.length ? selectedNames.join(", ") : "None"}</strong>
          </p>
          <p>
            <span>Total stake</span>
            <strong>TZS {money(stake)}</strong>
          </p>
          {selections.length > 0 && (
            <ul className="animal-payouts" aria-label="Possible payouts">
              {selections.map(id => (
                <li key={id}>
                  {animalById(id)!.name} wins TZS {money(animalPayout(id, bet))}
                </li>
              ))}
            </ul>
          )}
          {selections.length > 0 && balance < stake && (
            <p className="animal-warning">Not enough credits for this stake. Choose fewer animals or a smaller bet.</p>
          )}
        </div>

        <div className="animal-bet">
          <span className="control-label" id="animal-bet-label">Bet per animal (TZS)</span>
          <div className="choices" role="group" aria-labelledby="animal-bet-label">
            {BETS.map(amount => (
              <button
                type="button"
                key={amount}
                disabled={locked || spinning || amount > balance}
                aria-pressed={bet === amount}
                className={bet === amount ? "choice selected" : "choice"}
                onClick={() => onBet(amount)}
              >
                {money(amount)}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          className="spin animal-spin"
          disabled={!canSpin}
          aria-label={spinning ? "Spinning" : `Spin Animal Spin for TZS ${money(stake)}`}
          onClick={onSpin}
        >
          {spinning ? "Wait" : "Spin"}
        </button>

        <p className="result animal-result" role="status">{resultText}</p>
      </div>
    </section>
  );
}
