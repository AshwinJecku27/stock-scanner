/**
 * Backtest + Sharpe-ratio weight optimisation CLI.
 *
 *   npm run backtest                          # 2 years, static universe, report only
 *   npm run backtest -- --years=2 --apply     # also activate recommended weights + calibration
 *   npm run backtest -- --mode=grouped        # full-market via Polygon grouped bars (paid plan, no survivorship bias)
 *   npm run backtest -- --delay=12500         # throttle per-ticker calls (Polygon free = 5/min)
 *
 * Writes backtest-results.json in the project root.
 */
import { writeFileSync } from "node:fs";
import { buildCandidates, DEFAULT_BT_CONFIG, optimizeWeights } from "../src/lib/backtest";
import { dailyBars, polygon, SECTOR_ETFS } from "../src/lib/providers";
import { addDays, etParts, isTradingDayStatic } from "../src/lib/time";
import type { Bar, Weights } from "../src/lib/types";
import { BACKTEST_UNIVERSE } from "../src/lib/universe";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"];
  }),
);
const years = Number(args.years ?? 2);
const mode = (args.mode ?? "list") as "list" | "grouped";
const delay = Number(args.delay ?? 0);
const apply = args.apply === "true";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;

async function loadList(from: string, to: string) {
  const tickers = [...Object.keys(BACKTEST_UNIVERSE), "SPY", "QQQ", ...new Set(Object.values(SECTOR_ETFS))];
  const bars = new Map<string, Bar[]>();
  const warnings: string[] = [];
  for (const [i, t] of tickers.entries()) {
    process.stdout.write(`\r  fetching ${t.padEnd(6)} ${i + 1}/${tickers.length}`);
    const b = await dailyBars(t, from, to, warnings);
    if (b.length) bars.set(t, b);
    if (delay) await sleep(delay);
  }
  console.log(`\n  loaded ${bars.size} tickers (${warnings.length} warnings)`);
  return { bars, sectors: new Map(Object.entries(BACKTEST_UNIVERSE)) };
}

async function loadGrouped(from: string, to: string) {
  if (!polygon.enabled()) throw new Error("--mode=grouped requires POLYGON_API_KEY");
  const bars = new Map<string, Bar[]>();
  let d = from;
  let n = 0;
  while (d <= to) {
    if (isTradingDayStatic(d)) {
      process.stdout.write(`\r  grouped ${d}`);
      const rows = await polygon.groupedDaily(d);
      for (const r of rows) {
        const { ticker, ...bar } = r;
        const list = bars.get(ticker) ?? [];
        list.push(bar);
        bars.set(ticker, list);
      }
      n++;
      if (delay) await sleep(delay);
    }
    d = addDays(d, 1);
  }
  // Drop tickers that never trade enough to pass the liquidity filter (saves memory/time).
  for (const [t, b] of bars) {
    const maxDv = Math.max(...b.map((x) => x.c * x.v));
    const keep = t === "SPY" || t === "QQQ" || Object.values(SECTOR_ETFS).includes(t);
    if (!keep && (b.length < 60 || maxDv < DEFAULT_BT_CONFIG.minDollarVolume)) bars.delete(t);
    else b.sort((a, c) => a.t - c.t);
  }
  console.log(`\n  ${n} sessions, ${bars.size} liquid tickers`);
  return { bars, sectors: undefined };
}

async function main() {
  const end = addDays(etParts().date, -1);
  const start = addDays(end, -Math.round(365 * years));
  const warmup = addDays(start, -120); // indicator warm-up
  console.log(`Daily 5 Stocks backtest — ${start} → ${end} (${mode} mode)`);

  const { bars, sectors } = mode === "grouped" ? await loadGrouped(warmup, end) : await loadList(warmup, end);
  if (!bars.has("SPY")) throw new Error("Could not load SPY bars — check your data provider keys.");

  console.log("  building candidate sets…");
  const days = buildCandidates({ bars, sectors, sectorEtfs: SECTOR_ETFS, startDate: start, endDate: end });
  console.log(`  ${days.length} sessions, ${days.reduce((s, d) => s + d.rows.length, 0)} candidate-days`);

  console.log("  optimising weights (walk-forward 70/30)…");
  const res = optimizeWeights(days);

  const row = (label: string, r: { sharpe: number; avgDaily: number; winRate?: number; totalReturn: number; maxDrawdown: number }) =>
    console.log(
      `  ${label.padEnd(28)} Sharpe ${r.sharpe.toFixed(2).padStart(6)}  avg/day ${pct(r.avgDaily).padStart(7)}  ` +
        `win ${r.winRate !== undefined ? pct(r.winRate).padStart(7) : "    n/a"}  total ${pct(r.totalReturn).padStart(8)}  maxDD ${pct(r.maxDrawdown)}`,
    );
  const fmtW = (w: Weights) =>
    Object.entries(w)
      .map(([k, v]) => `${k} ${(v * 100).toFixed(1)}%`)
      .join(" · ");

  console.log(`\nTrain ${res.trainRange.join(" → ")}   Test ${res.testRange.join(" → ")}`);
  row("Spec weights — train", res.base.train);
  row("Spec weights — TEST", res.base.test);
  row("Optimised — train", res.best.train);
  row("Optimised — TEST", res.best.test);
  row("SPY open→close — TEST", res.benchmarkTest);
  console.log(`\nOptimised weights:  ${fmtW(res.best.weights)}`);
  console.log(`Recommended:        ${fmtW(res.recommended)} ${res.accepted ? "(optimised)" : "(spec — optimiser rejected)"}`);
  console.log(`Calibration:        expected = ${res.calibration.intercept.toFixed(4)} + ${res.calibration.slope.toFixed(3)} × edge × ATR%`);
  console.log("\nNotes:");
  for (const n of res.notes) console.log(`  • ${n}`);
  if (mode === "list") console.log("  • Static universe has survivorship bias; results are optimistic. Use --mode=grouped for a fairer test.");

  writeFileSync(
    "backtest-results.json",
    JSON.stringify(
      {
        ...res,
        base: { train: strip(res.base.train), test: strip(res.base.test) },
        best: { weights: res.best.weights, train: strip(res.best.train), test: strip(res.best.test) },
        mode,
        generatedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  console.log("\nSaved backtest-results.json");

  if (apply) {
    const { setActiveWeights, saveCalibration } = await import("../src/lib/settings");
    const { prisma } = await import("../src/lib/prisma");
    await setActiveWeights(res.recommended, res.accepted ? "optimizer" : "default", {
      trainSharpe: res.accepted ? res.best.train.sharpe : res.base.train.sharpe,
      testSharpe: res.accepted ? res.best.test.sharpe : res.base.test.sharpe,
      testWinRate: res.accepted ? res.best.test.winRate : res.base.test.winRate,
      notes: `${mode} backtest ${start}→${end}. ${res.notes.at(-1)}`,
    });
    await saveCalibration(res.calibration);
    await prisma.$disconnect();
    console.log("Applied recommended weights and calibration to the database.");
  }
}

function strip<T extends { dailyReturns: number[]; picks: unknown[] }>(r: T) {
  const { dailyReturns, picks, ...rest } = r;
  return { ...rest, days: dailyReturns.length, picks: picks.length };
}

main().catch((err) => {
  console.error("\nBacktest failed:", err);
  process.exit(1);
});
