# African Big Five Casino

This demo uses virtual credits. Each spin commits its stake, drawn board, payout,
history, and statistics in one IndexedDB transaction before animation. Refreshing
during animation restores the settled board and balance. Game data is local to
the browser profile and site origin. The first load imports the previous
localStorage balance, sound, and notification settings. The previous version
kept the remaining state in memory.

The game pays once per maximal run of three, four, or five identical symbols.
Runs can start anywhere in a row or column. Horizontal and vertical wins add
together, including when they share cells. A combo marks a spin with a win in
both directions and adds no separate payout.

Run the reproducible RTP simulation with Node.js 22.18 or newer.

```sh
npm run simulate:rtp
npm run simulate:rtp -- 1000000 42
```

The output reports gross payout per credit wagered, the calculated expectation,
an approximate 95% confidence interval, and the shares of spins with any payout
or with a combo. Rates are fractions, so 0.85 represents 85%.

## Animal Spin (demo paytable)

A second game on the same virtual-credit balance. The player taps up to 3 symbols on a 30-segment wheel and sets a stake for each one. The wheel lands on one segment.

- Each symbol has its own stake: a whole TZS amount from 100 to 1,000,000, set by typing or quick adds. The total stake is the sum, and it must not exceed the balance.
- A paying symbol wins if the wheel lands on one of its segments: payout = that symbol's stake × multiplier. Stakes on other symbols are lost.
- Free wins if it lands on a Free segment: no credits, but 5 free Casino spins are added to the Casino.
- Segment layout: a fixed order (`WHEEL` in `src/engine/animal.ts`) with copies of each symbol at least 3 segments apart, so a saved result is the same after a refresh.

| Symbol | Segments | Win chance | Multiplier | Expected return |
| --- | --- | --- | --- | --- |
| Simba | 2 | 6.67% | 13.8× | 92% |
| Tembo | 3 | 10% | 9.2× | 92% |
| Chui | 4 | 13.33% | 6.9× | 92% |
| Kifaru | 5 | 16.67% | 5.52× | 92% |
| Nyati | 6 | 20% | 4.6× | 92% |
| Diamond | 1 | 3.33% | 27.6× | 92% |
| Gold | 2 | 6.67% | 13.8× | 92% |
| Silver | 3 | 10% | 9.2× | 92% |
| Free | 4 | 13.33% | 0× credits + 5 Casino spins | about 57% (estimate) |

Each paying symbol returns about 92% of its stake in expectation, so any selection of paying symbols returns between 0.915 and 0.925 (`animalReturnRange`). This is a demo paytable, not an approved one.

Free's value is an estimate: 4/30 × 5 spins × about 0.861 base Casino return per spin (about 0.57). It excludes free-spin chains, and it is not in the 92% figure. Tune the Free segments or the free-spin award if you want it to match.

Stake, balance check, draw, payout, free-spin award and result are saved in one IndexedDB transaction. Refresh restores the stored result without another draw or debit.
