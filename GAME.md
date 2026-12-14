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

A second game on the same virtual-credit balance. The player taps up to 8 segments on a 30-segment wheel and sets a stake on each one. The wheel lands on one segment.

- Each segment has its own stake, a whole TZS amount from 100 to 1,000,000, set by typing or quick adds. The total stake is the sum, and it must not exceed the balance.
- A stake pays only if the wheel stops on its exact segment. Other stakes are lost.
- A paying segment pays its stake × its symbol's multiplier: Diamond 47, Gold 38, Simba 35, Silver 30, Tembo 28, Chui 26, Kifaru 24, Nyati 21. Each segment has a 1-in-30 chance, and the paying segments average about 92% in expectation.
- Animation: the pointer runs 50 steps per second for 5 seconds, then slows through 25, 10, 5, 3 and 1 steps per second, one second each, and stops on the segment already decided. The result is saved before the animation starts, so it is not changed by the animation.
- Free segments pay no credits. Landing on a selected Free segment adds 5 free Casino spins.
- Symbols per segment: Simba 2, Tembo 3, Chui 4, Kifaru 5, Nyati 6, Diamond 1, Gold 2, Silver 3, Free 4 (Free is 4 of 30).
- Segment layout: a fixed order (`WHEEL` in `src/engine/animal.ts`) with copies of each symbol at least 3 segments apart, so a saved result is the same after a refresh.

Free's value is an estimate: 4/30 × 5 spins × about 0.861 base Casino return per spin (about 0.57). It excludes free-spin chains and is not in the 92% figure.

Stake, balance check, draw, payout, free-spin award and result are saved in one IndexedDB transaction. Refresh restores the stored result without another draw or debit.
