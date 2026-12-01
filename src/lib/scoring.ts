/**
 * Scoring engine.
 *
 * Each of the five factor groups is mapped to a 0–100 sub-score (50 = neutral),
 * then combined with the active weights:
 *
 *   composite = Σ wᵢ · scoreᵢ / Σ wᵢ
 *
 * Missing inputs score as neutral (50) and lower `coverage`, which in turn
 * lowers the confidence score of the trade plan. The model is LONG-ONLY:
 * it ranks stocks to buy at the open and sell before the close.
 */
import type {
  Calibration,
  FactorScores,
  RawFactors,
  ScoredCandidate,
  TradePlan,
  Weights,
} from "./types";
import { DEFAULT_CALIBRATION, FACTOR_KEYS } from "./types";

// ── helpers ────────────────────────────────────────────────────────────────

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Smooth squash of any real number into (-1, 1). `scale` is the value that maps to ≈0.76. */
const squash = (x: number, scale: number) => Math.tanh(x / scale);

/** Weighted mean of (score, weight) pairs, skipping null scores. Returns 50 if none. */
function blend(parts: Array<[number | null, number]>): number {
  let s = 0;
  let w = 0;
  for (const [score, weight] of parts) {
    if (score === null || !Number.isFinite(score)) continue;
    s += score * weight;
    w += weight;
  }
  return w > 0 ? clamp(s / w, 0, 100) : 50;
}

// ── factor sub-scores ──────────────────────────────────────────────────────

/** 30% — Technical momentum: gap, pre-market trend, VWAP, RSI, MACD, MAs, ATR. */
export function scoreTechnical(r: RawFactors): number {
  // Gap: reward moderate gap-ups (2–8%); fade exhausted gaps (>15%) and gap-downs.
  let gap: number | null = null;
  if (r.gapPct !== null) {
    const g = r.gapPct * 100;
    if (g < 0) gap = 50 + 35 * squash(g, 3); // gap down → below neutral
    else if (g <= 8) gap = 50 + 45 * squash(g, 3);
    else gap = 50 + 45 * squash(8, 3) - 2.5 * (g - 8); // exhaustion penalty above 8%
  }

  const pmMomentum =
    r.premarketMomentumPct === null ? null : 50 + 45 * squash(r.premarketMomentumPct * 100, 2);

  // Holding above pre-market VWAP = buyers in control.
  const vwapPos =
    r.vwapDistancePct === null ? null : 50 + 45 * squash(r.vwapDistancePct * 100, 1);

  // RSI: sweet spot 55–70; overbought (>80) and weak (<40) are penalised.
  let rsiScore: number | null = null;
  if (r.rsi14 !== null) {
    const x = r.rsi14;
    if (x < 40) rsiScore = 30 + (x - 20) * 0.5;
    else if (x < 55) rsiScore = 40 + (x - 40) * 2;
    else if (x <= 70) rsiScore = 70 + (x - 55);
    else if (x <= 80) rsiScore = 85 - (x - 70) * 2;
    else rsiScore = 65 - (x - 80) * 2.5;
  }

  let macdScore: number | null = null;
  if (r.macdHist !== null) {
    macdScore = 50 + 35 * squash(r.macdHist * 1000, 3);
    if (r.macdHistRising !== null) macdScore += r.macdHistRising ? 10 : -10;
  }

  let maScore: number | null = null;
  if (r.aboveSma20 !== null || r.aboveSma50 !== null) {
    maScore = 50;
    if (r.aboveSma20 !== null) maScore += r.aboveSma20 ? 15 : -15;
    if (r.aboveSma50 !== null) maScore += r.aboveSma50 ? 10 : -10;
    if (r.sma20SlopePct !== null) maScore += 15 * squash(r.sma20SlopePct * 100, 0.3);
  }

  // ATR: intraday trades need range. Too little = no upside, too much = noise.
  let atrScore: number | null = null;
  if (r.atrPct !== null) {
    const a = r.atrPct * 100;
    atrScore = a < 1 ? 35 : a <= 2 ? 35 + (a - 1) * 30 : a <= 6 ? 65 + (a - 2) * 3.75 : 80 - (a - 6) * 4;
  }

  return blend([
    [gap, 0.25],
    [pmMomentum, 0.15],
    [vwapPos, 0.15],
    [rsiScore, 0.12],
    [macdScore, 0.12],
    [maScore, 0.13],
    [atrScore, 0.08],
  ]);
}

/** 25% — Volume strength: relative pre-market volume + liquidity depth. */
export function scoreVolume(r: RawFactors): number {
  // RVOL on a log scale: 1x → 50, 2x → ~70, 4x → ~85, 8x → ~93
  const rv = r.rvol === null ? null : 50 + 45 * squash(Math.log2(Math.max(r.rvol, 0.01)), 2);
  // $20M → 50, $200M → ~70, $2B → ~85
  const liq =
    r.avgDollarVolume === null
      ? null
      : 50 + 40 * squash(Math.log10(Math.max(r.avgDollarVolume, 1) / 20e6), 1.2);
  return blend([
    [rv, 0.8],
    [liq, 0.2],
  ]);
}

/** 20% — News & catalysts: sentiment, earnings, analyst actions. */
export function scoreNews(r: RawFactors): number {
  const sentiment = r.newsSentiment === null ? null : 50 + 45 * clamp(r.newsSentiment, -1, 1);

  // Earnings are only a positive catalyst if the market agrees (gap up).
  let earnings: number | null = null;
  if (r.earningsToday) {
    const g = r.gapPct ?? 0;
    earnings = g > 0.01 ? 80 : g < -0.01 ? 25 : 50;
  }

  const analyst =
    r.analystAction === "upgrade" ? 85 : r.analystAction === "downgrade" ? 15 : r.analystAction === "init" ? 60 : null;

  // News volume amplifies sentiment slightly (more coverage = more attention).
  const flow =
    r.newsCount === null || r.newsSentiment === null
      ? null
      : 50 + 20 * squash(r.newsCount, 5) * Math.sign(r.newsSentiment);

  return blend([
    [sentiment, 0.45],
    [earnings, 0.2],
    [analyst, 0.25],
    [flow, 0.1],
  ]);
}

/** 15% — Unusual options activity from the prior session. */
export function scoreOptions(r: RawFactors): number {
  const cp =
    r.callPutVolumeRatio === null
      ? null
      : 50 + 40 * squash(Math.log2(Math.max(r.callPutVolumeRatio, 0.01)), 1.5);
  // Volume / open interest > 0.5 is unusual; directional read comes from call/put ratio.
  const unusual =
    r.optionsVolumeOiRatio === null
      ? null
      : 50 +
        35 *
          squash(r.optionsVolumeOiRatio, 0.5) *
          (r.callPutVolumeRatio === null ? 0.3 : Math.sign(Math.log(Math.max(r.callPutVolumeRatio, 0.01))));
  return blend([
    [cp, 0.6],
    [unusual, 0.4],
  ]);
}

/** 10% — Market trend: SPY/QQQ pre-market, SPY trend, sector strength. */
export function scoreMarket(r: RawFactors): number {
  const spy = r.spyChangePct === null ? null : 50 + 40 * squash(r.spyChangePct * 100, 0.6);
  const qqq = r.qqqChangePct === null ? null : 50 + 40 * squash(r.qqqChangePct * 100, 0.8);
  const trend = r.spyAboveSma20 === null ? null : r.spyAboveSma20 ? 65 : 35;
  const sector = r.sectorChangePct === null ? null : 50 + 45 * squash(r.sectorChangePct * 100, 0.8);
  return blend([
    [spy, 0.3],
    [qqq, 0.2],
    [trend, 0.2],
    [sector, 0.3],
  ]);
}

export function factorScores(r: RawFactors): FactorScores {
  return {
    technical: scoreTechnical(r),
    volume: scoreVolume(r),
    news: scoreNews(r),
    options: scoreOptions(r),
    market: scoreMarket(r),
  };
}

export function normalizeWeights(w: Weights): Weights {
  const total = FACTOR_KEYS.reduce((s, k) => s + Math.max(0, w[k]), 0) || 1;
  return Object.fromEntries(FACTOR_KEYS.map((k) => [k, Math.max(0, w[k]) / total])) as Weights;
}

export function compositeScore(scores: FactorScores, weights: Weights): number {
  const w = normalizeWeights(weights);
  return FACTOR_KEYS.reduce((s, k) => s + w[k] * scores[k], 0);
}

/** Fraction of the core inputs that were actually observed. */
export function dataCoverage(r: RawFactors): number {
  const core: unknown[] = [
    r.gapPct, r.premarketMomentumPct, r.vwapDistancePct, r.rsi14, r.macdHist,
    r.aboveSma20, r.atrPct, r.rvol, r.newsSentiment, r.earningsToday,
    r.callPutVolumeRatio, r.spyChangePct, r.sectorChangePct,
  ];
  return core.filter((x) => x !== null && x !== undefined).length / core.length;
}

export function scoreCandidate(
  base: Omit<ScoredCandidate, "scores" | "composite" | "coverage">,
  weights: Weights,
): ScoredCandidate {
  const scores = factorScores(base.raw);
  return {
    ...base,
    scores,
    composite: compositeScore(scores, weights),
    coverage: dataCoverage(base.raw),
  };
}

/**
 * Rank candidates and choose the top N, capping exposure to any one sector
 * so a single sector move doesn't drive all five picks.
 */
export function selectTop(
  candidates: ScoredCandidate[],
  n = 5,
  maxPerSector = 2,
): ScoredCandidate[] {
  const sorted = [...candidates].sort((a, b) => b.composite - a.composite);
  const picked: ScoredCandidate[] = [];
  const perSector = new Map<string, number>();
  for (const c of sorted) {
    const s = c.sector ?? "Unknown";
    if ((perSector.get(s) ?? 0) >= maxPerSector && s !== "Unknown") continue;
    picked.push(c);
    perSector.set(s, (perSector.get(s) ?? 0) + 1);
    if (picked.length === n) break;
  }
  // If the sector cap left us short, fill with the best remaining names.
  for (const c of sorted) {
    if (picked.length === n) break;
    if (!picked.includes(c)) picked.push(c);
  }
  return picked;
}

// ── trade plan ─────────────────────────────────────────────────────────────

/**
 * Entry / target / stop / expected return / confidence / risk.
 * Targets and stops are scaled by ATR so they adapt to each stock's typical range.
 */
export function buildTradePlan(
  c: ScoredCandidate,
  calibration: Calibration = DEFAULT_CALIBRATION,
): TradePlan {
  const entry = c.price;
  const atrPct = c.raw.atrPct ?? 0.025;
  const edge = (c.composite - 50) / 50; // -1 … +1

  const predictedReturn = clamp(
    calibration.intercept + calibration.slope * edge * atrPct,
    -0.05,
    0.08,
  );

  // Target: at least half an ATR, or 1.5× the expected move. Stop: 0.4 ATR.
  const targetPct = clamp(Math.max(0.5 * atrPct, 1.5 * Math.abs(predictedReturn)), 0.005, 0.15);
  const stopPct = clamp(0.4 * atrPct, 0.004, 0.08);

  // Confidence: logistic on composite, discounted by missing data.
  const logistic = 1 / (1 + Math.exp(-(c.composite - 55) / 7));
  const confidence = clamp(100 * logistic * (0.6 + 0.4 * c.coverage), 1, 99);

  const gapAbs = Math.abs(c.raw.gapPct ?? 0);
  const riskRating: TradePlan["riskRating"] =
    atrPct > 0.06 || gapAbs > 0.1 || c.price < 10
      ? "HIGH"
      : atrPct > 0.03 || gapAbs > 0.05
        ? "MEDIUM"
        : "LOW";

  return {
    entryPrice: round2(entry),
    targetPrice: round2(entry * (1 + targetPct)),
    stopLoss: round2(entry * (1 - stopPct)),
    predictedReturn,
    confidence: Math.round(confidence * 10) / 10,
    riskRating,
  };
}

export const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Simulates the intraday exit against a price path. Stops are assumed to fill
 * before targets when both are touched in the same bar (conservative).
 */
export function simulateExit(
  bars: { o: number; h: number; l: number; c: number }[],
  entry: number,
  target: number,
  stop: number,
): { exitPrice: number; reason: "TARGET" | "STOP" | "CLOSE" } {
  for (const b of bars) {
    // A bar that opens through a level fills at the open (gap through the order).
    if (b.l <= stop) return { exitPrice: Math.min(stop, b.o), reason: "STOP" };
    if (b.h >= target) return { exitPrice: Math.max(target, b.o), reason: "TARGET" };
  }
  const lastBar = bars[bars.length - 1];
  return { exitPrice: lastBar ? lastBar.c : entry, reason: "CLOSE" };
}
