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
