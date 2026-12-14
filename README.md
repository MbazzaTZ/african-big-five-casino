# African Big Five Casino

A virtual five-reel slot game. Line up three or more matching animals across, down or on a diagonal to win. Credits are virtual only; no real money is wagered.

## Features

- 5 × 3 reels with eight symbols, including the Big Five
- Bet sizes from TZS 100 to 2,000, with Normal, Quick and Turbo speeds
- Auto spins with a count, checked against your balance
- Synthesised casino sounds and optional browser notifications
- Balance and bet saved in the browser

## Development

```bash
npm install
npm run dev     # start the dev server
npm run build   # type-check and build to dist/
npm run lint    # run ESLint
npm test        # run the Vitest suite
```

## Deployment

The app is a static Vite build. Vercel detects it automatically: framework Vite, build command `npm run build`, output `dist`. Each push to `main` redeploys.

## Project layout

- `src/engine/` game logic and tests (board generation, paylines, payouts)
- `src/App.tsx` the game UI
- `src/sound.ts` Web Audio sound effects
- `public/images/` symbol, logo and background artwork (WebP)
