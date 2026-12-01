# Daily 5 Stocks

A Next.js 15 app that screens U.S. stocks before the open each trading day and publishes **five long-only intraday ideas**: buy at the open, sell by 15:55 ET. It also records how each pick actually did, tracks performance, and ships a backtester that tunes the factor weights for Sharpe ratio using walk-forward validation.

> **Educational use only — not financial advice.** This is a screening tool. Its picks are not recommendations to buy or sell securities. Intraday trading carries a substantial risk of loss.

---

## Contents

1. [What you get](#what-you-get)
2. [Project structure](#project-structure)
3. [How the model works](#how-the-model-works)
4. [Quick start (local)](#quick-start-local)
5. [Environment variables](#environment-variables)
6. [Deploying to Vercel](#deploying-to-vercel)
7. [Backtesting & weight optimisation](#backtesting--weight-optimisation)
8. [API reference](#api-reference)
9. [Honest limitations](#honest-limitations)
10. [Taking it to a multi-user SaaS](#taking-it-to-a-multi-user-saas)

---

## What you get

| Area | Details |
|---|---|
| **Dashboard** | Today's 5 picks: ticker, company, live/current price, entry, target, stop, confidence (0–100), risk (Low/Med/High), expected return, reason, and factor bars. Dark by default with a light toggle. Responsive. |
| **Stock detail** | Factor-score chart, every raw indicator, data coverage, an AI-written reason, bull thesis, key risk and intraday strategy, recent headlines, and earlier appearances. |
| **Performance** | Win rate, average daily return, average pick return, total return, Sharpe, max drawdown, 30D/90D/1Y/All ranges, equity curve, daily-returns, rolling win-rate and sector charts, plus predicted-vs-actual correlation. |
| **Automation** | 08:30 ET screener and ~16:10 ET close job on Vercel Cron. Both are DST-proof and idempotent. |
| **Data** | Adapters for Polygon.io, Alpaca, Finnhub, Alpha Vantage, NewsAPI and Yahoo Finance, each with fallbacks. |
| **Alerts** | Email (Resend), Telegram, and Web Push (VAPID + service worker). |
| **Extras** | CSV export, watchlist, paper trading (manual or automatic), admin settings, run logs. |
| **Backtest** | Two-year walk-forward Sharpe optimisation that also fits the expected-return calibration. |
| **Tests** | `npm test`: 21 offline tests covering indicators, scoring, exits, the calendar, stats and the optimiser. |

## Project structure

```
daily-5-stocks/
├── prisma/
│   ├── schema.prisma          # daily_picks, pick_runs, factor_weights, settings, watchlist, paper_trades, subscribers
│   └── seed.ts                # default config + clearly-labelled SAMPLE picks
├── scripts/
│   ├── backtest.ts            # npm run backtest  — 2y walk-forward Sharpe optimisation
│   ├── run-job.ts             # npm run picks:generate / picks:close (no HTTP)
│   └── selftest.ts            # npm test — offline unit tests
├── public/                    # sw.js (push), manifest, icon
├── src/
│   ├── middleware.ts          # Basic-auth for /settings, /paper, /watchlist
│   ├── app/
│   │   ├── page.tsx           # Home — today's 5 picks
│   │   ├── performance/       # Track record + charts
│   │   ├── stock/[ticker]/    # Scoring breakdown
│   │   ├── settings/          # Integrations, weights, preferences, alerts, jobs, run log
│   │   ├── watchlist/         # Watchlist
│   │   ├── paper/             # Paper trading
│   │   ├── actions.ts         # Server Actions (all mutations)
│   │   └── api/
│   │       ├── cron/generate-picks/   # 08:30 ET job
│   │       ├── cron/close-picks/      # post-close job
│   │       ├── picks/                 # JSON feed
│   │       ├── performance/           # JSON stats
│   │       ├── export/                # CSV
│   │       └── subscribe/             # Web Push subscriptions
│   ├── components/            # PickCard, charts (Recharts), forms, badges, nav…
│   └── lib/
│       ├── pipeline.ts        # generatePicks() / closePicks()
│       ├── scoring.ts         # factor sub-scores, composite, trade plan, exit simulation
│       ├── features.ts        # bars → RawFactors (shared by live + backtest)
│       ├── indicators.ts      # SMA, EMA, RSI, MACD, ATR, VWAP
│       ├── backtest.ts        # candidate builder, evaluator, optimiser
│       ├── providers/         # polygon, alpaca, finnhub, alphavantage, newsapi, yahoo + facade
│       ├── analysis.ts        # deterministic write-ups + optional Claude rewrite
│       ├── notify.ts          # email / Telegram / push
│       ├── performance.ts     # stats (win rate, Sharpe, drawdown, equity curve…)
│       ├── settings.ts        # preferences, active weights, calibration
│       ├── time.ts            # ET clock, NYSE holidays, early closes
│       └── …
├── vercel.json                # crons + function durations
└── .github/workflows/daily-picks.yml   # optional external scheduler
```

## How the model works

### 1. Universe and liquidity filters (08:30 ET)
- Full-market snapshot from Polygon, with OTC names excluded. Without Polygon, Alpaca's most-actives and movers lists are used instead.
- Only **common stocks** are kept (Polygon reference `type=CS`; otherwise a regex removes warrants, units and preferreds).
- Price must be **≥ $5** (both the pre-market price and the previous close).
- Prior-day dollar volume and 20-day average dollar volume must both be **≥ $20M**.
- A pre-filter ranks names by pre-market participation plus gap, and the top 60 move on (`SCREENER_MAX_CANDIDATES`).

### 2. Factor sub-scores (each 0–100, where 50 is neutral)
| Factor | Default weight | Inputs |
|---|---|---|
| Technical Momentum | **30%** | Gap % (gaps of 2–8% score best; gaps above 8% are penalised as exhausted), pre-market momentum, distance from pre-market VWAP, RSI(14) (55–70 is the sweet spot), MACD histogram and its slope, price vs SMA20/50 and SMA20 slope, ATR % |
| Volume Strength | **25%** | Pre-market **RVOL**, meaning today's 04:00→08:30 volume divided by the same window over the past 10 sessions, plus depth of 20-day dollar volume |
| News Sentiment | **20%** | Provider sentiment (Finnhub → Alpha Vantage → headline lexicon → NewsAPI), earnings today (scored positive only if the stock is gapping up), analyst up/downgrades and initiations |
| Options Activity | **15%** | Prior-session call/put volume ratio and volume/open-interest across the chain (Polygon Options) |
| Market Trend | **10%** | SPY and QQQ pre-market change, whether SPY is above its 20-day SMA, and the sector ETF's pre-market change |

`composite = Σ wᵢ · scoreᵢ`. Any input that is missing scores neutral and lowers **data coverage**, which in turn lowers confidence.

### 3. Selection
The 15 strongest names on technicals and volume go through the catalyst step (news, earnings, analyst actions, options, sector). The five highest composites are then chosen, **with at most two per sector** (configurable).

### 4. Trade plan
- **Entry**: the pre-market price. In tracking, the actual fill is the official open.
- **Target**: `max(0.5·ATR, 1.5·|expected return|)`. **Stop**: `0.4·ATR`.
- **Expected return**: `intercept + slope · ((composite − 50)/50) · ATR%`. The backtest fits this.
- **Confidence**: a logistic of the composite, scaled down when data coverage is low.
- **Risk**: High if ATR > 6%, gap > 10% or price < $10; Medium if ATR > 3% or gap > 5%; otherwise Low.

### 5. Tracking (after the close)
The close job replays the session on 1-minute bars. It fills at the open, then exits at whichever of stop or target trades first, or at the 15:55 price (12:55 on early-close days). If a stop and target fall in the same bar, the stop is assumed to have filled first.

## Quick start (local)

```bash
# 1. Install
npm install

# 2. Configure
cp .env.example .env              # add DATABASE_URL + at least POLYGON_API_KEY or Alpaca keys

# 3. Database (any Postgres: Neon, Supabase, Docker…)
npx prisma db push                # or: npx prisma migrate dev --name init
npm run db:seed                   # default weights + SAMPLE data so the UI isn't empty

# 4. Run
npm run dev                       # http://localhost:3000

# 5. Try a real run (works any time; outside pre-market it uses the latest quotes)
npm run picks:generate -- --force --no-notify
npm run picks:close               # after 16:00 ET

# 6. Tests
npm test
```

Sample picks are flagged `is_sample` and every page that shows them carries a banner. Remove them with `npm run db:seed -- --clear` once real picks start arriving.

> Locally, keep everything in `.env` (git-ignored): Next.js, the Prisma CLI and the `npm run` scripts all read it.

## Environment variables

See **`.env.example`** for the full annotated template. Minimum to run:

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` / `DIRECT_URL` | ✅ | Pooled and direct Postgres URLs |
| `POLYGON_API_KEY` *or* `ALPACA_API_KEY_ID` + `ALPACA_API_SECRET_KEY` | ✅ | Polygon is strongly recommended. Real-time pre-market snapshots need a paid Stocks plan, and options flow needs an Options plan. |
| `CRON_SECRET` | ✅ in prod | Vercel Cron sends it as a Bearer token |
| `ADMIN_PASSWORD` | ✅ in prod | Basic auth for admin pages (user `admin`). Admin pages are open in dev and locked in prod if this is unset. |
| `FINNHUB_API_KEY` | recommended | Earnings, analyst actions, news, sectors |
| `ALPHA_VANTAGE_API_KEY`, `NEWSAPI_KEY` | optional | News fallbacks |
| `ANTHROPIC_API_KEY` | optional | Claude-written explanations. Without it, deterministic templates are used. |
| `RESEND_API_KEY`, `TELEGRAM_*`, `*VAPID*` | optional | Alerts. Generate VAPID keys with `npm run vapid`. |

**API keys never go in the database.** The Settings page shows only whether each key is configured.

## Deploying to Vercel

1. **Push** the repo to GitHub, GitLab or Bitbucket.
2. **Create the database.** In Vercel → Storage, add Neon Postgres (or bring your own). Copy the pooled URL to `DATABASE_URL` and the direct URL to `DIRECT_URL`.
3. **Import the project** in Vercel. The framework is detected as Next.js automatically. The build command `prisma generate && next build` is already in `package.json`.
4. **Add environment variables** from `.env.example` under Project → Settings → Environment Variables. Set `NEXT_PUBLIC_APP_URL` to your production URL.
5. **Create the schema** once, from your machine, with the production `DATABASE_URL`/`DIRECT_URL` in your local `.env`:
   ```bash
   npx prisma db push
   npm run db:seed -- --config-only     # default weights + preferences, no sample picks
   ```
   (For versioned migrations, use `prisma migrate dev` locally and add `prisma migrate deploy` to the build.)
6. **Deploy.** `vercel.json` registers four crons:
   - `30 12 * * 1-5` and `30 13 * * 1-5` → `/api/cron/generate-picks`
   - `10 20 * * 1-5` and `10 21 * * 1-5` → `/api/cron/close-picks`

   Vercel Cron runs in UTC, and ET moves with daylight saving. Each endpoint therefore checks the ET clock: only the call that lands at 08:30 ET runs the screener, and the other one exits immediately. The jobs are also idempotent.
7. **Plan limits.** The screener makes many API calls and can take 1–3 minutes. `maxDuration` is set to 300s; confirm that your Vercel plan allows that duration. **Vercel Hobby crons are not guaranteed to fire at the scheduled minute**, so for an 08:30 run use Pro, or use the included GitHub Actions workflow (`.github/workflows/daily-picks.yml`, which needs the `APP_URL` and `CRON_SECRET` repo secrets). Any external scheduler that sends `Authorization: Bearer $CRON_SECRET` also works.
8. **Verify** with `curl -H "Authorization: Bearer $CRON_SECRET" "https://your-app.vercel.app/api/cron/generate-picks?force=1&notify=0"` and check the run log in Settings.

## Backtesting & weight optimisation

```bash
npm run backtest                         # 2 years, built-in liquid universe (117 names), report only
npm run backtest -- --mode=grouped       # full market via Polygon grouped daily bars (paid plan)
npm run backtest -- --delay=12500        # throttle for Polygon's free tier (5 calls/min)
npm run backtest -- --apply              # activate recommended weights + calibration in the DB
```

What it does:
1. For every session it builds features using **only information available at the open**: indicators through the prior day, the opening gap, prior-day RVOL, and SPY, QQQ and sector gaps. It then applies the same filters, pre-filter, scorer, sector cap and top-5 selection as the live system.
2. It simulates open → stop / target / close on daily bars, deducting 10 bps per round trip.
3. It splits the data **walk-forward, 70/30**. A Dirichlet random search followed by local refinement maximises the **training-set Sharpe**, with an L1 penalty that pulls toward the spec weights to limit overfitting.
4. New weights are **accepted only if they beat the spec weights on the untouched 30% test set**. Otherwise the spec weights stay.
5. It fits the expected-return calibration by OLS on the training picks.
6. It prints train and test Sharpe, win rate, average per day, total return and max drawdown against **SPY open→close**, and writes `backtest-results.json`.

Re-run it monthly, e.g. with a scheduled GitHub Action plus `--apply`.

## API reference

| Route | Method | Auth | Purpose |
|---|---|---|---|
| `/api/cron/generate-picks` | GET | Bearer `CRON_SECRET` | Run the screener (`?force=1`, `?notify=0`) |
| `/api/cron/close-picks` | GET | Bearer `CRON_SECRET` | Record exits (`?date=YYYY-MM-DD`) |
| `/api/picks` | GET | public | Picks for `?date=` (default: latest) |
| `/api/performance` | GET | public | Stats + daily series (`?days=90`) |
| `/api/export` | GET | public | CSV of picks (`?days=90`) |
| `/api/subscribe` | POST/DELETE | public | Web Push subscription |

Admin mutations (weights, preferences, watchlist, paper trades, manual runs, email subscribers) are Server Actions in `src/app/actions.ts`. Each one re-checks admin auth.

## Honest limitations

Read these before marketing the product:

- **No model reliably predicts which stocks will outperform on a given day.** Intraday returns are dominated by noise. Run the backtest and look at the **test-set** Sharpe against SPY open→close before trusting anything. If the out-of-sample edge isn't there, say so to users.
- The backtest can't see historical **news sentiment or options flow** (those factors are neutral in it and their weights are held fixed). Pre-market RVOL and VWAP are approximated from daily data. The static universe has survivorship bias; `--mode=grouped` avoids most of it.
- Live performance excludes commissions and slippage, and assumes you fill exactly at the official open, which you won't.
- Free API tiers (Finnhub 60/min, Alpha Vantage 25/day, Polygon free 5/min with delayed data) are **not enough** for a reliable 08:30 run. Budget for paid Polygon at minimum.
- NewsAPI's free plan forbids production use. The Yahoo endpoint is unofficial.
- Publishing specific trade ideas to paying subscribers may bring regulatory obligations (e.g. under U.S. investment-adviser rules and their "publisher's exclusion"). Get legal advice before you charge for it.

## Taking it to a multi-user SaaS

The app is single-tenant (one admin, public read-only dashboard). To sell it:
- Replace Basic auth with Auth.js or Clerk, and scope `watchlist`, `paper_trades` and `subscribers` per user.
- Add Stripe Checkout + webhooks, and gate the stock-detail pages and alerts by plan.
- Move each pick's alert fan-out to a queue (e.g. Upstash QStash) if subscriber counts grow.
- Add terms of service, a privacy policy, and keep the disclaimer on every page (it's in the footer already).
