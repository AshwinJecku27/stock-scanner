/**
 * Turns raw price/volume history into the RawFactors the scorer consumes.
 * Shared by the live screener and the backtester so both score identically.
 */
import { atr, lastFinite, macd, mean, rsi, sma, vwap } from "./indicators";
import { etParts, PREMARKET_OPEN_MIN, SCREEN_TIME_MIN } from "./time";
import type { Bar, RawFactors } from "./types";

export type DailyTechnicals = Pick<
  RawFactors,
  | "rsi14"
  | "macdHist"
  | "macdHistRising"
  | "aboveSma20"
  | "aboveSma50"
  | "sma20SlopePct"
  | "atrPct"
  | "avgDollarVolume"
>;

/**
 * Indicators from COMPLETED daily bars (i.e. through the previous session),
 * evaluated against `price` (the pre-market / opening price) so nothing
 * from the trading day being predicted leaks in.
 */
export function dailyTechnicals(bars: Bar[], price: number): DailyTechnicals {
  const closes = bars.map((b) => b.c);
  const n = closes.length;

  const rsiSeries = rsi(closes, 14);
  const m = macd(closes);
  const sma20 = sma(closes, 20);
  const sma50 = sma(closes, 50);
  const atrSeries = atr(bars, 14);

  const hist = lastFinite(m.hist);
  const prevHist = n >= 2 && Number.isFinite(m.hist[n - 2]) ? m.hist[n - 2] : null;
  const s20 = lastFinite(sma20);
  const s50 = lastFinite(sma50);
  const s20Prev = n >= 6 && Number.isFinite(sma20[n - 6]) ? sma20[n - 6] : null;
  const atrLast = lastFinite(atrSeries);
  const recent = bars.slice(-20);

  return {
    rsi14: lastFinite(rsiSeries),
    macdHist: hist !== null && price > 0 ? hist / price : null,
    macdHistRising: hist !== null && prevHist !== null ? hist > prevHist : null,
    aboveSma20: s20 !== null ? price > s20 : null,
    aboveSma50: s50 !== null ? price > s50 : null,
    sma20SlopePct: s20 !== null && s20Prev ? ((s20 / s20Prev - 1) / 5) : null,
    atrPct: atrLast !== null && price > 0 ? atrLast / price : null,
    avgDollarVolume: recent.length ? mean(recent.map((b) => b.c * b.v)) : null,
  };
}

export interface PremarketFactors {
  rvol: number | null;
  vwapDistancePct: number | null;
  premarketMomentumPct: number | null;
  premarketVolume: number;
}

/**
 * Pre-market factors from extended-hours intraday bars (any bar size ≤ 30 min).
 * RVOL compares today's 04:00→asOf volume with the same window on prior days,
 * which is far more meaningful than comparing against full-day volume.
 */
export function premarketFactors(
  intraday: Bar[],
  today: string,
  lastPrice: number,
  asOfMinutes = SCREEN_TIME_MIN,
): PremarketFactors {
  const byDay = new Map<string, Bar[]>();
  for (const b of intraday) {
    const p = etParts(b.t);
    if (p.minutes < PREMARKET_OPEN_MIN || p.minutes >= asOfMinutes) continue;
    const list = byDay.get(p.date) ?? [];
    list.push(b);
    byDay.set(p.date, list);
  }

  const todayBars = (byDay.get(today) ?? []).sort((a, b) => a.t - b.t);
  const todayVol = todayBars.reduce((s, b) => s + b.v, 0);
  const priorVols = [...byDay.entries()]
    .filter(([d]) => d < today)
    .map(([, bars]) => bars.reduce((s, b) => s + b.v, 0))
    .slice(-10);
  const avgPrior = priorVols.length ? mean(priorVols) : 0;

  const pmVwap = vwap(todayBars);
  const firstOpen = todayBars[0]?.o;

  return {
    rvol: avgPrior > 0 ? todayVol / avgPrior : todayVol > 0 ? 5 : null,
    vwapDistancePct: pmVwap ? lastPrice / pmVwap - 1 : null,
    premarketMomentumPct: firstOpen ? lastPrice / firstOpen - 1 : null,
    premarketVolume: todayVol,
  };
}
