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

A second game on the same virtual-credit balance. The player picks 1 to 5 animals; the wheel has 20 segments and lands on one.

- Stake = selections × bet. Each selection is staked separately.
- Win if the landed animal was selected: payout = bet × multiplier. Otherwise the stake is lost.
- Demo multipliers and win chances (rules table in `src/engine/animal.ts`):

| Animal | Segments | Win chance | Multiplier |
| --- | --- | --- | --- |
| Simba | 2 | 10% | 9.2× |
| Tembo | 3 | 15% | 6.13× |
| Chui | 4 | 20% | 4.6× |
| Kifaru | 5 | 25% | 3.68× |
| Nyati | 6 | 30% | 3.07× |

Each animal's expected return is about 92%, so any selection count returns about 92% (`animalReturnRange` gives the exact range, 0.915 to 0.925). This is a demo paytable, not an approved one.

Stake, balance check, draw, payout and result are saved in one IndexedDB transaction. Refresh restores the stored result without another draw or debit.
