/**
 * Backtest + factor-weight optimizer.
 *
 * Simulation (per trading day d):
 *   1. Features use ONLY information available at the open of d:
 *      indicators through d−1, the opening gap, prior-day RVOL, SPY/QQQ/sector gaps.
 *   2. Liquidity filter → pre-filter (gap + participation) → score → top 5 (sector cap).
 *   3. Buy at the open, stop = 0.4·ATR, target = 0.5·ATR, else sell at the close.
 *      When a daily bar touches both levels the STOP is assumed first (conservative).
 *   4. Round-trip costs (default 10 bps) are deducted from every trade.
 *
 * Optimizer: walk-forward. Weights are searched on the first 70% of days to
 * maximise annualised Sharpe (with an L1 penalty pulling toward the spec weights),
 * then validated on the untouched last 30%. New weights are only recommended
 * if they beat the default weights out-of-sample.
 *
 * Limitations (stated in the report too):
 *   • Historical news sentiment and options flow aren't available from these APIs,
 *     so those factors are neutral (50) in the backtest and their weights are held fixed.
 *   • Pre-market RVOL/VWAP need tick history; the backtest uses prior-day RVOL as a proxy.
 */
import { atr, macd, mean, rsi, sma, stdev } from "./indicators";
import { clamp, factorScores, normalizeWeights } from "./scoring";
import { etParts } from "./time";
import { emptyRawFactors, type Bar, type FactorScores, type Weights, DEFAULT_WEIGHTS, FACTOR_KEYS } from "./types";

export interface BacktestInput {
  /** Daily bars per ticker, ascending. */
  bars: Map<string, Bar[]>;
  /** Optional ticker → sector label (enables sector strength + sector cap). */
  sectors?: Map<string, string>;
  /** Sector label → ETF ticker whose bars are present in `bars`. */
  sectorEtfs?: Record<string, string>;
  startDate: string;
  endDate: string;
}

export interface BacktestConfig {
  topN: number;
  maxPerSector: number;
  minPrice: number;
  minDollarVolume: number;
  minGapPct: number;
  prefilterN: number;
  costBps: number; // round trip
  targetAtr: number;
  stopAtr: number;
}

export const DEFAULT_BT_CONFIG: BacktestConfig = {
  topN: 5,
  maxPerSector: 2,
  minPrice: 5,
  minDollarVolume: 20e6,
  minGapPct: -0.01,
  prefilterN: 60,
  costBps: 10,
  targetAtr: 0.5,
  stopAtr: 0.4,
};

/** One scored candidate on one day, with its realised outcome. */
export interface CandidateRow {
  ticker: string;
  sector: string | null;
  scores: FactorScores;
  atrPct: number;
  ret: number; // net of costs
  exit: "TARGET" | "STOP" | "CLOSE";
}

export interface DayCandidates {
  date: string;
  rows: CandidateRow[];
  benchmark: number | null; // SPY open→close
}

interface Series {
  bars: Bar[];
  dateIdx: Map<string, number>;
  rsi: number[];
  hist: number[];
  sma20: number[];
  sma50: number[];
  atr: number[];
  vol20: number[];
  dollarVol20: number[];
}

function buildSeries(bars: Bar[]): Series {
  const closes = bars.map((b) => b.c);
  return {
    bars,
    dateIdx: new Map(bars.map((b, i) => [etParts(b.t).date, i])),
    rsi: rsi(closes, 14),
    hist: macd(closes).hist,
    sma20: sma(closes, 20),
    sma50: sma(closes, 50),
    atr: atr(bars, 14),
    vol20: sma(bars.map((b) => b.v), 20),
    dollarVol20: sma(bars.map((b) => b.v * b.c), 20),
  };
}

const gapAt = (s: Series | undefined, date: string) => {
  const j = s?.dateIdx.get(date);
  if (!s || j === undefined || j < 1) return null;
  return s.bars[j].o / s.bars[j - 1].c - 1;
};

/** Precompute every day's candidate set with factor scores and outcomes. Weight-independent. */
export function buildCandidates(input: BacktestInput, cfg: BacktestConfig = DEFAULT_BT_CONFIG): DayCandidates[] {
  const series = new Map<string, Series>();
  for (const [t, b] of input.bars) if (b.length >= 60) series.set(t, buildSeries(b));
  const spy = series.get("SPY");
  const qqq = series.get("QQQ");
  if (!spy) throw new Error("SPY bars are required for the backtest");

  const etfTickers = new Set(Object.values(input.sectorEtfs ?? {}));
  const dates = [...spy.dateIdx.keys()].filter((d) => d >= input.startDate && d <= input.endDate).sort();
  const out: DayCandidates[] = [];
  const costs = cfg.costBps / 10_000;

  for (const date of dates) {
    const spyGap = gapAt(spy, date);
    const qqqGap = gapAt(qqq, date);
    const sj = spy.dateIdx.get(date)!;
    const spyAboveSma20 = Number.isFinite(spy.sma20[sj - 1]) ? spy.bars[sj].o > spy.sma20[sj - 1] : null;

    const pre: Array<{ ticker: string; s: Series; j: number; gap: number; rvolPrev: number }> = [];
    for (const [ticker, s] of series) {
      if (ticker === "SPY" || ticker === "QQQ" || etfTickers.has(ticker)) continue;
      const j = s.dateIdx.get(date);
      if (j === undefined || j < 55) continue;
      const today = s.bars[j];
      const prev = s.bars[j - 1];
      if (today.o < cfg.minPrice || prev.c < cfg.minPrice) continue;
      if (!(s.dollarVol20[j - 1] >= cfg.minDollarVolume)) continue;
      const gap = today.o / prev.c - 1;
      if (gap < cfg.minGapPct) continue;
      const avgVolBefore = s.vol20[j - 2];
      const rvolPrev = avgVolBefore > 0 ? prev.v / avgVolBefore : 1;
      pre.push({ ticker, s, j, gap, rvolPrev });
    }
    // Same spirit as the live pre-filter: participation + gap.
    pre.sort(
      (a, b) =>
        Math.log10(b.rvolPrev) + 8 * clamp(b.gap, -0.05, 0.12) - (Math.log10(a.rvolPrev) + 8 * clamp(a.gap, -0.05, 0.12)),
    );

    const rows: CandidateRow[] = [];
    for (const { ticker, s, j, gap, rvolPrev } of pre.slice(0, cfg.prefilterN)) {
      const today = s.bars[j];
      const price = today.o;
      const p = j - 1; // last completed bar
      const atrAbs = s.atr[p];
      if (!Number.isFinite(atrAbs)) continue;
      const atrPct = atrAbs / price;
      const sector = input.sectors?.get(ticker) ?? null;
      const etf = sector ? input.sectorEtfs?.[sector] : undefined;

      const raw = {
        ...emptyRawFactors(),
        gapPct: gap,
        rsi14: Number.isFinite(s.rsi[p]) ? s.rsi[p] : null,
        macdHist: Number.isFinite(s.hist[p]) ? s.hist[p] / price : null,
        macdHistRising: Number.isFinite(s.hist[p - 1]) ? s.hist[p] > s.hist[p - 1] : null,
        aboveSma20: Number.isFinite(s.sma20[p]) ? price > s.sma20[p] : null,
        aboveSma50: Number.isFinite(s.sma50[p]) ? price > s.sma50[p] : null,
        sma20SlopePct: Number.isFinite(s.sma20[p - 5]) ? (s.sma20[p] / s.sma20[p - 5] - 1) / 5 : null,
        atrPct,
        rvol: rvolPrev,
        avgDollarVolume: s.dollarVol20[p],
        spyChangePct: spyGap,
        qqqChangePct: qqqGap,
        spyAboveSma20,
        sectorEtf: etf ?? null,
        sectorChangePct: etf ? gapAt(series.get(etf), date) : null,
      };

      const target = price * (1 + clamp(cfg.targetAtr * atrPct, 0.005, 0.15));
      const stop = price * (1 - clamp(cfg.stopAtr * atrPct, 0.004, 0.08));
      // Entry is the open itself, so the open can never be beyond either level.
      let exitPrice = today.c;
      let exit: CandidateRow["exit"] = "CLOSE";
      if (today.l <= stop) {
        exitPrice = stop;
        exit = "STOP";
      } else if (today.h >= target) {
        exitPrice = target;
        exit = "TARGET";
      }

      rows.push({ ticker, sector, scores: factorScores(raw), atrPct, ret: exitPrice / price - 1 - costs, exit });
    }

    const sb = spy.bars[sj];
    out.push({ date, rows, benchmark: sb.c / sb.o - 1 });
  }
  return out;
}

export interface EvalResult {
  dailyReturns: number[];
  picks: Array<{ date: string; edgeAtr: number; ret: number }>;
  sharpe: number;
  avgDaily: number;
  winRate: number;
  totalReturn: number;
  maxDrawdown: number;
}

export function evaluate(days: DayCandidates[], weights: Weights, cfg: BacktestConfig = DEFAULT_BT_CONFIG): EvalResult {
  const w = normalizeWeights(weights);
  const dailyReturns: number[] = [];
  const picks: EvalResult["picks"] = [];
  let wins = 0;
  let n = 0;
  for (const day of days) {
    if (!day.rows.length) continue;
    const ranked = day.rows
      .map((r) => ({ r, c: FACTOR_KEYS.reduce((s, k) => s + w[k] * r.scores[k], 0) }))
      .sort((a, b) => b.c - a.c);
    const chosen: typeof ranked = [];
    const perSector = new Map<string, number>();
    for (const x of ranked) {
      const sec = x.r.sector ?? `_${x.r.ticker}`;
      if ((perSector.get(sec) ?? 0) >= cfg.maxPerSector) continue;
      chosen.push(x);
      perSector.set(sec, (perSector.get(sec) ?? 0) + 1);
      if (chosen.length === cfg.topN) break;
    }
    if (!chosen.length) continue;
    const rets = chosen.map((x) => x.r.ret);
    dailyReturns.push(mean(rets));
    for (const x of chosen) {
      picks.push({ date: day.date, edgeAtr: ((x.c - 50) / 50) * x.r.atrPct, ret: x.r.ret });
      if (x.r.ret > 0) wins++;
      n++;
    }
  }
  return { ...summarize(dailyReturns), dailyReturns, picks, winRate: n ? wins / n : 0 };
}

export function summarize(daily: number[]) {
  const sd = stdev(daily);
  let eq = 1;
  let peak = 1;
  let dd = 0;
  for (const r of daily) {
    eq *= 1 + r;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, 1 - eq / peak);
  }
  return {
    sharpe: daily.length > 2 && sd > 0 ? (mean(daily) / sd) * Math.sqrt(252) : 0,
    avgDaily: daily.length ? mean(daily) : 0,
    totalReturn: eq - 1,
    maxDrawdown: dd,
  };
}

/** Deterministic PRNG so optimizer runs are reproducible. */
export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface OptimizeResult {
  recommended: Weights;
  accepted: boolean;
  base: { train: EvalResult; test: EvalResult };
  best: { weights: Weights; train: EvalResult; test: EvalResult };
  benchmarkTest: ReturnType<typeof summarize>;
  calibration: { intercept: number; slope: number };
  trainRange: [string, string];
  testRange: [string, string];
  notes: string[];
}

/** Sharpe-ratio weight optimisation with walk-forward validation. */
export function optimizeWeights(
  days: DayCandidates[],
  opts: { base?: Weights; samples?: number; trainFrac?: number; lambda?: number; seed?: number; cfg?: BacktestConfig } = {},
): OptimizeResult {
  const base = normalizeWeights(opts.base ?? DEFAULT_WEIGHTS);
  const cfg = opts.cfg ?? DEFAULT_BT_CONFIG;
  const samples = opts.samples ?? 1500;
  const lambda = opts.lambda ?? 0.5;
  const rand = mulberry32(opts.seed ?? 42);

  const usable = days.filter((d) => d.rows.length > 0);
  if (usable.length < 60) throw new Error(`Need at least 60 trading days with candidates (have ${usable.length}).`);
  const split = Math.floor(usable.length * (opts.trainFrac ?? 0.7));
  const train = usable.slice(0, split);
  const test = usable.slice(split);

  // News & options are unobservable historically → keep their weights; optimise the rest.
  const fixed = { news: base.news, options: base.options };
  const free = 1 - fixed.news - fixed.options;
  const make = (t: number, v: number, m: number): Weights => {
    const s = t + v + m || 1;
    return { technical: (free * t) / s, volume: (free * v) / s, market: (free * m) / s, ...fixed };
  };
  const dist = (w: Weights) => FACTOR_KEYS.reduce((s, k) => s + Math.abs(w[k] - base[k]), 0);
  const objective = (w: Weights) => evaluate(train, w, cfg).sharpe - lambda * dist(w);

  // Dirichlet(1,1,1) random search, then local refinement around the incumbent.
  const expSample = () => -Math.log(1 - rand());
  let bestW = base;
  let bestObj = objective(base);
  for (let i = 0; i < samples; i++) {
    const w = make(expSample(), expSample(), expSample());
    const o = objective(w);
    if (o > bestObj) [bestW, bestObj] = [w, o];
  }
  for (let step = 0.1; step >= 0.0125; step /= 2) {
    for (let i = 0; i < 60; i++) {
      const w = make(
        Math.max(0.001, bestW.technical + (rand() - 0.5) * step),
        Math.max(0.001, bestW.volume + (rand() - 0.5) * step),
        Math.max(0.001, bestW.market + (rand() - 0.5) * step),
      );
      const o = objective(w);
      if (o > bestObj) [bestW, bestObj] = [w, o];
    }
  }

  const baseTrain = evaluate(train, base, cfg);
  const baseTest = evaluate(test, base, cfg);
  const bestTrain = evaluate(train, bestW, cfg);
  const bestTest = evaluate(test, bestW, cfg);
  const accepted = bestTest.sharpe > baseTest.sharpe;
  const recommended = accepted ? bestW : base;

  // Calibrate expected return = intercept + slope · edge · ATR% on TRAIN picks (OLS).
  const tp = evaluate(train, recommended, cfg).picks;
  const mx = mean(tp.map((p) => p.edgeAtr));
  const my = mean(tp.map((p) => p.ret));
  let num = 0;
  let den = 0;
  for (const p of tp) {
    num += (p.edgeAtr - mx) * (p.ret - my);
    den += (p.edgeAtr - mx) ** 2;
  }
  const slope = clamp(den > 0 ? num / den : 0, 0, 1);
  const intercept = clamp(my - slope * mx, -0.01, 0.01);

  const notes = [
    "News sentiment and options activity are neutral in the backtest (no point-in-time history); their weights were held fixed.",
    "Pre-market RVOL is proxied by prior-day RVOL; pre-market VWAP/momentum are unavailable on daily bars.",
    "Daily bars cannot show whether stop or target traded first; the stop is assumed first (conservative).",
    accepted
      ? "Optimised weights beat the spec weights out-of-sample and are recommended."
      : "Optimised weights did NOT beat the spec weights out-of-sample — keeping the spec weights (likely overfit).",
  ];

  return {
    recommended,
    accepted,
    base: { train: baseTrain, test: baseTest },
    best: { weights: bestW, train: bestTrain, test: bestTest },
    benchmarkTest: summarize(test.map((d) => d.benchmark ?? 0)),
    calibration: { intercept, slope },
    trainRange: [train[0].date, train[train.length - 1].date],
    testRange: [test[0].date, test[test.length - 1].date],
    notes,
  };
}
