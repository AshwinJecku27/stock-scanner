/**
 * Data facade: one function per data need, each trying providers in priority order
 * and falling back gracefully. The pipeline only talks to this module.
 *
 * Priority:
 *   quotes/universe : Polygon → Alpaca
 *   bars            : Polygon → Alpaca → Yahoo
 *   news sentiment  : Finnhub (premium) → Alpha Vantage → Finnhub headlines → NewsAPI
 *   analyst actions : Finnhub
 *   earnings        : Finnhub
 *   options flow    : Polygon (Options plan)
 *   calendar        : Alpaca → static NYSE table
 */
import { addDays, isTradingDayStatic, NYSE_EARLY_CLOSES } from "../time";
import type { Bar, Snapshot } from "../types";
import { lexiconSentiment } from "../sentiment";
import { alpaca } from "./alpaca";
import { alphaVantage } from "./alphavantage";
import { finnhub } from "./finnhub";
import { newsApi } from "./newsapi";
import { polygon } from "./polygon";
import { yahoo } from "./yahoo";

export { alpaca, alphaVantage, finnhub, newsApi, polygon, yahoo };

type Warn = string[];

async function firstOk<T>(
  attempts: Array<[string, boolean, () => Promise<T>]>,
  warnings: Warn,
  label: string,
  isEmpty: (v: T) => boolean = (v) => v == null || (Array.isArray(v) && v.length === 0),
): Promise<{ value: T | null; source: string | null }> {
  for (const [name, enabled, fn] of attempts) {
    if (!enabled) continue;
    try {
      const value = await fn();
      if (!isEmpty(value)) return { value, source: name };
    } catch (err) {
      warnings.push(`${label} via ${name}: ${(err as Error).message}`);
    }
  }
  return { value: null, source: null };
}

export function anyQuoteProvider() {
  return polygon.enabled() || alpaca.enabled();
}

/** Full-market (or movers-based) snapshot universe for the pre-market screen. */
export async function marketSnapshots(warnings: Warn) {
  const r = await firstOk<Snapshot[]>(
    [
      ["polygon", polygon.enabled(), () => polygon.allSnapshots()],
      [
        "alpaca",
        alpaca.enabled(),
        async () => alpaca.snapshots(await alpaca.moversUniverse()),
      ],
    ],
    warnings,
    "snapshots",
  );
  return { snapshots: r.value ?? [], source: r.source };
}

export async function snapshotsFor(tickers: string[], warnings: Warn): Promise<Map<string, Snapshot>> {
  const r = await firstOk<Snapshot[]>(
    [
      ["polygon", polygon.enabled(), () => polygon.snapshots(tickers)],
      ["alpaca", alpaca.enabled(), () => alpaca.snapshots(tickers)],
    ],
    warnings,
    "index snapshots",
  );
  return new Map((r.value ?? []).map((s) => [s.ticker, s]));
}

export async function dailyBars(ticker: string, from: string, to: string, warnings: Warn) {
  const r = await firstOk<Bar[]>(
    [
      ["polygon", polygon.enabled(), () => polygon.dailyBars(ticker, from, to)],
      ["alpaca", alpaca.enabled(), () => alpaca.dailyBars(ticker, from, to)],
      ["yahoo", yahoo.enabled(), () => yahoo.dailyBars(ticker, from, to)],
    ],
    warnings,
    `daily bars ${ticker}`,
  );
  return r.value ?? [];
}

export async function intradayBars(ticker: string, from: string, to: string, minutes: number, warnings: Warn) {
  const r = await firstOk<Bar[]>(
    [
      ["polygon", polygon.enabled(), () => polygon.intradayBars(ticker, from, to, minutes)],
      ["alpaca", alpaca.enabled(), () => alpaca.intradayBars(ticker, from, to, minutes)],
      ["yahoo", yahoo.enabled(), () => yahoo.intradayBars(ticker, from, to, minutes)],
    ],
    warnings,
    `intraday bars ${ticker}`,
  );
  return r.value ?? [];
}

let csCache: { date: string; map: Map<string, string> } | null = null;
/** Common-stock whitelist + names (Polygon). Null when unavailable → regex filter used instead. */
export async function commonStocks(today: string, warnings: Warn) {
  if (csCache?.date === today) return csCache.map;
  if (!polygon.enabled()) return null;
  try {
    const map = await polygon.commonStocks();
    csCache = { date: today, map };
    return map;
  } catch (err) {
    warnings.push(`reference tickers: ${(err as Error).message}`);
    return null;
  }
}

export interface NewsResult {
  sentiment: number | null;
  count: number | null;
  headlines: string[];
  source: string | null;
}

export async function newsFor(ticker: string, companyName: string, today: string, warnings: Warn): Promise<NewsResult> {
  const since = addDays(today, -2);
  let headlines: string[] = [];
  let count: number | null = null;

  // Headlines from Finnhub are free; grab them first for display + lexicon fallback.
  if (finnhub.enabled()) {
    try {
      const news = await finnhub.companyNews(ticker, since, today);
      headlines = news.slice(0, 5).map((n) => n.headline);
      count = news.length;
      // Premium model first
      try {
        const s = await finnhub.newsSentiment(ticker);
        if (s !== null) return { sentiment: s, count, headlines, source: "finnhub" };
      } catch {
        /* premium endpoint not on plan — fall through */
      }
    } catch (err) {
      warnings.push(`finnhub news ${ticker}: ${(err as Error).message}`);
    }
  }

  if (alphaVantage.enabled()) {
    try {
      const av = await alphaVantage.newsSentiment(ticker, `${since}T00:00`);
      if (av) return { ...av, headlines: headlines.length ? headlines : av.headlines, source: "alphavantage" };
    } catch (err) {
      warnings.push(`alphavantage ${ticker}: ${(err as Error).message}`);
    }
  }

  if (headlines.length) {
    return { sentiment: lexiconSentiment(headlines), count, headlines, source: "finnhub-lexicon" };
  }

  if (newsApi.enabled()) {
    try {
      const n = await newsApi.headlines(companyName, ticker, since);
      if (n) return { ...n, source: "newsapi" };
    } catch (err) {
      warnings.push(`newsapi ${ticker}: ${(err as Error).message}`);
    }
  }
  return { sentiment: null, count, headlines, source: null };
}

/** Is `date` a full or early-close trading session? */
export async function isTradingDay(date: string, warnings: Warn = []): Promise<boolean> {
  if (alpaca.enabled()) {
    try {
      const days = await alpaca.tradingDays(date, date);
      return days.has(date);
    } catch (err) {
      warnings.push(`alpaca calendar: ${(err as Error).message}`);
    }
  }
  return isTradingDayStatic(date);
}

export function isEarlyClose(date: string) {
  return NYSE_EARLY_CLOSES.has(date);
}

// ── sector mapping ────────────────────────────────────────────────────────

export const SECTOR_ETFS: Record<string, string> = {
  Technology: "XLK",
  Semiconductors: "SMH",
  Communication: "XLC",
  "Consumer Discretionary": "XLY",
  "Consumer Staples": "XLP",
  Energy: "XLE",
  Financials: "XLF",
  "Health Care": "XLV",
  Biotechnology: "XBI",
  Industrials: "XLI",
  Materials: "XLB",
  "Real Estate": "XLRE",
  Utilities: "XLU",
};

/** Map Finnhub's free-text industry onto one of our sectors. */
export function sectorFromIndustry(industry: string | null | undefined): string | null {
  if (!industry) return null;
  const i = industry.toLowerCase();
  const rules: Array<[RegExp, string]> = [
    [/semiconductor/, "Semiconductors"],
    [/biotech|life sciences/, "Biotechnology"],
    [/pharma|health|medical/, "Health Care"],
    [/software|technology|internet|it services|electronic|hardware|communications equipment/, "Technology"],
    [/media|telecom|entertainment|communication/, "Communication"],
    [/bank|financ|insurance|capital markets|asset/, "Financials"],
    [/oil|gas|energy|coal/, "Energy"],
    [/retail|auto|hotel|restaurant|leisure|textile|consumer products|apparel/, "Consumer Discretionary"],
    [/food|beverage|tobacco|household/, "Consumer Staples"],
    [/real estate|reit/, "Real Estate"],
    [/utilit/, "Utilities"],
    [/chemical|metal|mining|material|paper|packaging|steel/, "Materials"],
    [/aerospace|defense|machinery|industrial|transport|airline|logistics|construction|building|marine|road/, "Industrials"],
  ];
  for (const [re, sector] of rules) if (re.test(i)) return sector;
  return null;
}
