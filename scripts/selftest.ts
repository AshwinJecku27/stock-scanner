/**
 * Offline self-test for the pure logic (no network, no database):
 * indicators, scoring, trade plans, exit simulation, stats, and the backtest optimiser
 * on synthetic data with a planted signal.   Run: npm test
 */
import assert from "node:assert/strict";
import { buildCandidates, evaluate, mulberry32, optimizeWeights } from "../src/lib/backtest";
import { atr, ema, macd, rsi, sma } from "../src/lib/indicators";
import { computeStats } from "../src/lib/performance";
import { buildTradePlan, compositeScore, factorScores, scoreCandidate, selectTop, simulateExit } from "../src/lib/scoring";
import { lexiconSentiment } from "../src/lib/sentiment";
import { addDays, etParts, isTradingDayStatic } from "../src/lib/time";
import { DEFAULT_WEIGHTS, emptyRawFactors, type Bar } from "../src/lib/types";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log("indicators");
test("sma", () => assert.deepEqual(sma([1, 2, 3, 4], 2).slice(1), [1.5, 2.5, 3.5]));
test("ema seeds with sma", () => assert.equal(ema([1, 2, 3, 4, 5], 3)[2], 2));
test("rsi of monotonic up series = 100", () => assert.equal(rsi(Array.from({ length: 30 }, (_, i) => i + 1)).at(-1), 100));
test("rsi bounded", () => {
  const r = mulberry32(1);
  const xs = Array.from({ length: 200 }, (_, i) => 100 + Math.sin(i / 5) * 5 + r());
  for (const v of rsi(xs).filter(Number.isFinite)) assert.ok(v >= 0 && v <= 100);
});
test("macd hist finite after warm-up", () => {
  const xs = Array.from({ length: 60 }, (_, i) => 100 + i * 0.5);
  assert.ok(Number.isFinite(macd(xs).hist.at(-1)!));
});
test("atr of constant-range bars", () => {
  const bars: Bar[] = Array.from({ length: 30 }, (_, i) => ({ t: i, o: 100, h: 101, l: 99, c: 100, v: 1 }));
  assert.ok(Math.abs(atr(bars).at(-1)! - 2) < 1e-9);
});

console.log("scoring");
const bullish = {
  ...emptyRawFactors(),
  gapPct: 0.04, premarketMomentumPct: 0.01, vwapDistancePct: 0.005, rsi14: 62, macdHist: 0.002,
  macdHistRising: true, aboveSma20: true, aboveSma50: true, sma20SlopePct: 0.003, atrPct: 0.035,
  rvol: 4, avgDollarVolume: 5e8, newsSentiment: 0.6, newsCount: 8, earningsToday: true,
  analystAction: "upgrade" as const, callPutVolumeRatio: 2.5, optionsVolumeOiRatio: 0.6,
  spyChangePct: 0.004, qqqChangePct: 0.006, spyAboveSma20: true, sectorChangePct: 0.008,
};
const bearish = {
  ...emptyRawFactors(),
  gapPct: -0.03, premarketMomentumPct: -0.01, vwapDistancePct: -0.006, rsi14: 35, macdHist: -0.002,
  macdHistRising: false, aboveSma20: false, aboveSma50: false, sma20SlopePct: -0.003, atrPct: 0.02,
  rvol: 0.6, avgDollarVolume: 3e7, newsSentiment: -0.5, newsCount: 3, earningsToday: false,
  analystAction: "downgrade" as const, callPutVolumeRatio: 0.5, optionsVolumeOiRatio: 0.2,
  spyChangePct: -0.006, qqqChangePct: -0.008, spyAboveSma20: false, sectorChangePct: -0.01,
};
test("all sub-scores within 0–100", () => {
  for (const r of [bullish, bearish, emptyRawFactors()])
    for (const v of Object.values(factorScores(r))) assert.ok(v >= 0 && v <= 100, String(v));
});
test("empty data is neutral (50)", () => assert.equal(compositeScore(factorScores(emptyRawFactors()), DEFAULT_WEIGHTS), 50));
test("bullish > 70 > 50 > bearish", () => {
  const b = compositeScore(factorScores(bullish), DEFAULT_WEIGHTS);
  const s = compositeScore(factorScores(bearish), DEFAULT_WEIGHTS);
  assert.ok(b > 70, `bullish ${b}`);
  assert.ok(s < 35, `bearish ${s}`);
});
test("exhausted 25% gap scores below a 5% gap", () => {
  const a = factorScores({ ...emptyRawFactors(), gapPct: 0.05 }).technical;
  const b = factorScores({ ...emptyRawFactors(), gapPct: 0.25 }).technical;
  assert.ok(a > b);
});
test("trade plan levels are ordered and confidence bounded", () => {
  const c = scoreCandidate({ ticker: "TEST", companyName: "Test", sector: "Technology", price: 100, raw: bullish }, DEFAULT_WEIGHTS);
  const p = buildTradePlan(c);
  assert.ok(p.stopLoss < p.entryPrice && p.entryPrice < p.targetPrice);
  assert.ok(p.confidence > 0 && p.confidence < 100);
  assert.ok(p.predictedReturn > 0);
});
test("sector cap limits concentration", () => {
  const mk = (t: string, sector: string, comp: number) => ({
    ticker: t, companyName: t, sector, price: 10, raw: emptyRawFactors(),
    scores: { technical: comp, volume: comp, news: comp, options: comp, market: comp }, composite: comp, coverage: 1,
  });
  const picks = selectTop([mk("A", "Tech", 90), mk("B", "Tech", 89), mk("C", "Tech", 88), mk("D", "Energy", 70), mk("E", "Fin", 60), mk("F", "Fin", 55)], 5, 2);
  assert.equal(picks.filter((p) => p.sector === "Tech").length, 2);
  assert.equal(picks.length, 5);
});

console.log("exits");
test("stop takes precedence in the same bar", () => {
  assert.equal(simulateExit([{ o: 100, h: 106, l: 94, c: 100 }], 100, 105, 95).reason, "STOP");
});
test("target hit", () => {
  const r = simulateExit([{ o: 100, h: 101, l: 99.5, c: 100.5 }, { o: 100.5, h: 105.2, l: 100, c: 105 }], 100, 105, 95);
  assert.deepEqual(r, { exitPrice: 105, reason: "TARGET" });
});
test("gap through stop fills at the open", () => {
  assert.equal(simulateExit([{ o: 93, h: 94, l: 92, c: 93 }], 100, 105, 95).exitPrice, 93);
});
test("otherwise exit at last bar close", () => {
  assert.deepEqual(simulateExit([{ o: 100, h: 101, l: 99, c: 100.7 }], 100, 105, 95), { exitPrice: 100.7, reason: "CLOSE" });
});

console.log("misc");
test("lexicon sentiment sign", () => {
  assert.ok(lexiconSentiment(["Company beats estimates and raises guidance, shares surge"]) > 0);
  assert.ok(lexiconSentiment(["Company misses, cuts outlook; shares plunge on SEC probe"]) < 0);
});
test("ET conversion across DST", () => {
  assert.equal(etParts(Date.parse("2026-07-01T12:30:00Z")).minutes, 8 * 60 + 30); // EDT
  assert.equal(etParts(Date.parse("2026-12-01T13:30:00Z")).minutes, 8 * 60 + 30); // EST
});
test("holiday calendar", () => {
  assert.equal(isTradingDayStatic("2026-11-26"), false); // Thanksgiving
  assert.equal(isTradingDayStatic("2026-12-01"), true);
});
test("performance stats", () => {
  const s = computeStats([
    { date: "2026-01-02", ticker: "A", sector: "T", predictedReturn: 0.01, actualReturn: 0.02, confidenceScore: 70 },
    { date: "2026-01-02", ticker: "B", sector: "T", predictedReturn: 0.005, actualReturn: -0.01, confidenceScore: 60 },
    { date: "2026-01-05", ticker: "C", sector: "E", predictedReturn: 0.01, actualReturn: 0.01, confidenceScore: 65 },
  ]);
  assert.equal(s.days, 2);
  assert.ok(Math.abs(s.winRate! - 2 / 3) < 1e-9);
  assert.ok(Math.abs(s.avgDailyReturn! - 0.0075) < 1e-9);
  assert.ok(Math.abs(s.totalReturn! - (1.005 * 1.01 - 1)) < 1e-9);
});

console.log("backtest (synthetic market with a planted volume signal)");
test("optimiser runs walk-forward and reports both splits", () => {
  const rand = mulberry32(7);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const start = "2024-01-02";
  const days: string[] = [];
  for (let d = start; days.length < 420; d = addDays(d, 1)) if (isTradingDayStatic(d)) days.push(d);
  const ts = (d: string) => Date.parse(`${d}T14:30:00Z`);
  const bars = new Map<string, Bar[]>();
  const mkSeries = (seed: number, signal: boolean) => {
    let price = 50 + seed;
    let prevV = 2e6;
    return days.map((d) => {
      const o = price * (1 + 0.004 * gauss());
      // planted edge: high prior-day volume → positive next-day open→close drift
      const drift = signal ? 0.004 * Math.tanh(Math.log2(prevV / 2e6)) : 0;
      const c = o * (1 + drift + 0.015 * gauss());
      const h = Math.max(o, c) * (1 + 0.005 * rand());
      const l = Math.min(o, c) * (1 - 0.005 * rand());
      const v = 2e6 * Math.exp(0.6 * gauss());
      prevV = v;
      price = c;
      return { t: ts(d), o, h, l, c, v };
    });
  };
  bars.set("SPY", mkSeries(400, false));
  bars.set("QQQ", mkSeries(350, false));
  for (let i = 0; i < 40; i++) bars.set(`T${i}`, mkSeries(i, true));
  const cands = buildCandidates({ bars, startDate: days[80], endDate: days.at(-1)! });
  assert.ok(cands.length > 300);
  const res = optimizeWeights(cands, { samples: 300 });
  assert.ok(Number.isFinite(res.base.test.sharpe) && Number.isFinite(res.best.test.sharpe));
  const sumW = Object.values(res.recommended).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sumW - 1) < 1e-9);
  const ev = evaluate(cands, res.recommended);
  console.log(
    `      test Sharpe spec=${res.base.test.sharpe.toFixed(2)} optimised=${res.best.test.sharpe.toFixed(2)} ` +
      `accepted=${res.accepted} volume weight=${(res.best.weights.volume * 100).toFixed(1)}% picks=${ev.picks.length}`,
  );
});

console.log(`\n${passed} tests passed`);
