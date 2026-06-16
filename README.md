# MarketPulse

A premium, full-stack **Financial Intelligence & Stock Recommendation Dashboard**.
React 19 SPA (Vite 6) + a custom Express server in TypeScript, styled with Tailwind CSS
in a cosmic charcoal/slate dark theme with emerald & rose accents.

## Architecture

```
index.html              App entry HTML
package.json            dev / build / start scripts
vite.config.ts          Vite + React + Tailwind v4 plugin
server.ts               Express server: /api routes, Gemini, Yahoo, Finnhub, Vite middleware
src/
  main.tsx              React initializer
  index.css             Tailwind import + Inter / JetBrains Mono fonts + animations
  types.ts              Shared TypeScript interfaces
  App.tsx               Client controller: caching, sync, tickers, search
  components/
    Sparkline.tsx       Inline SVG trend charts (gradient + pulse node)
    IndexCard.tsx       Index summary cards (S&P 500, NASDAQ, Dow Jones)
    StockCard.tsx       Recommendation boards w/ expandable metrics + news drawer
```

## Scripts

```bash
npm install          # install dependencies
npm run dev          # tsx server.ts — Express + Vite middleware (HMR) on :5173
npm run build        # vite build  +  esbuild server.ts -> dist/server.cjs
npm start            # node dist/server.cjs — production on :3000
npm run typecheck    # tsc --noEmit
```

## Backend — `GET /api/market-data`

A single unified telemetry route that runs five resilient steps:

1. **AI grounded screening** — if `GEMINI_API_KEY` is set, `gemini-3.5-flash` is
   prompted with Google Search grounding to recommend 6–14 catalyst names.
2. **Simulation fallback** — missing key or HTTP 429 falls back to a randomized
   6–8 subset of pre-seeded S&P 500 heavyweights.
3. **Pricing sync** — bulk `yahoo-finance2` quotes for indices (`^GSPC`, `^IXIC`,
   `^DJI`) and equities: price, volume, market cap, trailing P/E, 52-week range.
4. **Micro-news** — if `FINNHUB_API_KEY` is set, the latest 3 articles per ticker.
5. **Resilient walks** — when live history is unavailable, a backward random-walk
   generator draws consistent, non-flatlining 10-day trends.

Every external dependency degrades gracefully, so the dashboard always renders.

## Configuration

All keys are **optional** (see `.env.example`). Copy it to `.env`:

```
GEMINI_API_KEY=    # enables live grounded screening
FINNHUB_API_KEY=   # enables per-ticker news
PORT=              # optional server port
```

With no keys, the app runs in **Deterministic Simulation Fallback** mode.

## Frontend highlights

- **Offline-first caching** via `localStorage` (`market_pulse_payload`) for instant
  recovery; an amber offline bar with manual retry when sync fails.
- **Sync control panel** — live/simulation banner, 60s auto-refresh toggle, animated
  progress bar countdown, spinning manual-sync trigger.
- **Section A** — three index cards with badges, point changes, arrows, 120×40 sparklines.
- **Section B** — searchable responsive recommendation grid; each card has an AI
  catalyst citation, gradient sparkline with pulse node, and an expandable drawer of
  fundamentals + nested news.

> For informational purposes only — not investment advice.
