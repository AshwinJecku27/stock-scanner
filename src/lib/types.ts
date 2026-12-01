/**
 * Shared domain types for the screener, scoring engine and backtester.
 * Everything in here is framework-free so it can run in scripts, tests and API routes.
 */

/** OHLCV bar. `t` is epoch milliseconds (bar start). */
export interface Bar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  /** volume-weighted average price for the bar, when the provider supplies it */
  vw?: number;
}

/** Point-in-time market snapshot for a ticker, as of the pre-market run. */
export interface Snapshot {
  ticker: string;
  prevClose: number;
  prevVolume: number;
  /** most recent trade price (pre-market if before 9:30 ET) */
  lastPrice: number;
  /** cumulative volume today (pre-market) — 0 if provider doesn't expose it */
  todayVolume: number;
  todayVwap?: number;
}

export type FactorKey = "technical" | "volume" | "news" | "options" | "market";
export const FACTOR_KEYS: FactorKey[] = ["technical", "volume", "news", "options", "market"];

export type Weights = Record<FactorKey, number>;

/** The weights from the product spec. The optimizer may replace these. */
export const DEFAULT_WEIGHTS: Weights = {
  technical: 0.3,
  volume: 0.25,
  news: 0.2,
  options: 0.15,
  market: 0.1,
};

export const FACTOR_LABELS: Record<FactorKey, string> = {
  technical: "Technical Momentum",
  volume: "Volume Strength",
  news: "News Sentiment",
  options: "Options Activity",
  market: "Market Trend",
};

/**
 * Raw indicator values. `null` means "not available" — the scorer treats it as neutral
 * and the confidence score is reduced in proportion to missing data.
 */
export interface RawFactors {
  // ── technical ──
  gapPct: number | null; // (pre-market price / prev close) - 1
  premarketMomentumPct: number | null; // last price vs first pre-market print
  vwapDistancePct: number | null; // last price vs pre-market VWAP
  rsi14: number | null;
  macdHist: number | null; // normalised by price (MACD histogram / price)
  macdHistRising: boolean | null;
  aboveSma20: boolean | null;
  aboveSma50: boolean | null;
  sma20SlopePct: number | null; // 5-day slope of SMA20, % per day
  atrPct: number | null; // ATR(14) / price

  // ── volume ──
  rvol: number | null; // pre-market volume vs average pre-market volume (same time window)
  avgDollarVolume: number | null; // 20-day average $ volume

  // ── news / catalysts ──
  newsSentiment: number | null; // -1 … +1
  newsCount: number | null;
  headlines: string[];
  earningsToday: boolean | null;
  earningsTiming: "bmo" | "amc" | "dmh" | null; // before open / after close / during
  analystAction: "upgrade" | "downgrade" | "init" | null;
  analystFirm: string | null;

  // ── options (prior session) ──
  callPutVolumeRatio: number | null;
  optionsVolumeOiRatio: number | null;
  optionsVolume: number | null;

  // ── market ──
  spyChangePct: number | null; // pre-market change
  qqqChangePct: number | null;
  spyAboveSma20: boolean | null;
  sectorEtf: string | null;
  sectorChangePct: number | null;
}

export type FactorScores = Record<FactorKey, number>;

export interface ScoredCandidate {
  ticker: string;
  companyName: string;
  sector: string | null;
  price: number;
  raw: RawFactors;
  scores: FactorScores;
  composite: number; // 0–100
  coverage: number; // 0–1 fraction of inputs that were available
}

export interface TradePlan {
  entryPrice: number;
  targetPrice: number;
  stopLoss: number;
  predictedReturn: number; // decimal
  confidence: number; // 0–100
  riskRating: "LOW" | "MEDIUM" | "HIGH";
}

export interface Analysis {
  reason: string;
  bullThesis: string;
  keyRisk: string;
  strategy: string;
}

/** Linear map from composite score to expected return, fitted by the backtester. */
export interface Calibration {
  /** expected return = intercept + slope × ((composite − 50) / 50) × atrPct */
  intercept: number;
  slope: number;
}

export const DEFAULT_CALIBRATION: Calibration = { intercept: 0, slope: 0.25 };

export function emptyRawFactors(): RawFactors {
  return {
    gapPct: null,
    premarketMomentumPct: null,
    vwapDistancePct: null,
    rsi14: null,
    macdHist: null,
    macdHistRising: null,
    aboveSma20: null,
    aboveSma50: null,
    sma20SlopePct: null,
    atrPct: null,
    rvol: null,
    avgDollarVolume: null,
    newsSentiment: null,
    newsCount: null,
    headlines: [],
    earningsToday: null,
    earningsTiming: null,
    analystAction: null,
    analystFirm: null,
    callPutVolumeRatio: null,
    optionsVolumeOiRatio: null,
    optionsVolume: null,
    spyChangePct: null,
    qqqChangePct: null,
    spyAboveSma20: null,
    sectorEtf: null,
    sectorChangePct: null,
  };
}
