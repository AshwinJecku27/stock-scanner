/**
 * Performance analytics over closed picks. `computeStats` is pure (unit-testable);
 * `loadPerformance` fetches from the DB.
 */
import { mean, stdev } from "./indicators";
import { addDays, etParts, fromDbDate, toDbDate } from "./time";

export interface PickOutcome {
  date: string;
  ticker: string;
  sector: string | null;
  predictedReturn: number;
  actualReturn: number;
  confidenceScore: number;
}

export interface DayRow {
  date: string;
  portfolioReturn: number; // equal-weight mean of that day's picks
  wins: number;
  picks: number;
  equity: number; // compounded, starts at 100
  rollingWinRate: number | null; // trailing 20 trading days, pick-level
}

export interface Stats {
  picks: number;
  days: number;
  winRate: number | null; // pick-level
  dayWinRate: number | null; // portfolio-level
  avgPickReturn: number | null;
  avgDailyReturn: number | null;
  totalReturn: number | null;
  sharpe: number | null; // annualised, daily portfolio returns
  maxDrawdown: number | null;
  bestPick: PickOutcome | null;
  worstPick: PickOutcome | null;
  predictionCorrelation: number | null; // corr(predicted, actual)
  series: DayRow[];
  sectors: Array<{ sector: string; count: number; avgReturn: number }>;
}

export function computeStats(rows: PickOutcome[]): Stats {
  const byDay = new Map<string, PickOutcome[]>();
  for (const r of rows) {
    const list = byDay.get(r.date) ?? [];
    list.push(r);
    byDay.set(r.date, list);
  }
  const days = [...byDay.keys()].sort();

  let equity = 100;
  let peak = 100;
  let maxDd = 0;
  const flat: PickOutcome[] = [];
  const series: DayRow[] = days.map((d) => {
    const list = byDay.get(d)!;
    flat.push(...list);
    const r = mean(list.map((p) => p.actualReturn));
    equity *= 1 + r;
    peak = Math.max(peak, equity);
    maxDd = Math.max(maxDd, 1 - equity / peak);
    const window = flat.slice(-20 * 5);
    return {
      date: d,
      portfolioReturn: r,
      wins: list.filter((p) => p.actualReturn > 0).length,
      picks: list.length,
      equity,
      rollingWinRate: window.length >= 10 ? window.filter((p) => p.actualReturn > 0).length / window.length : null,
    };
  });

  const daily = series.map((s) => s.portfolioReturn);
  const sd = stdev(daily);
  const sectorMap = new Map<string, number[]>();
  for (const r of rows) {
    const k = r.sector ?? "Unknown";
    sectorMap.set(k, [...(sectorMap.get(k) ?? []), r.actualReturn]);
  }
  const sorted = [...rows].sort((a, b) => b.actualReturn - a.actualReturn);

  return {
    picks: rows.length,
    days: days.length,
    winRate: rows.length ? rows.filter((r) => r.actualReturn > 0).length / rows.length : null,
    dayWinRate: daily.length ? daily.filter((r) => r > 0).length / daily.length : null,
    avgPickReturn: rows.length ? mean(rows.map((r) => r.actualReturn)) : null,
    avgDailyReturn: daily.length ? mean(daily) : null,
    totalReturn: daily.length ? equity / 100 - 1 : null,
    sharpe: daily.length > 2 && sd > 0 ? (mean(daily) / sd) * Math.sqrt(252) : null,
    maxDrawdown: daily.length ? maxDd : null,
    bestPick: sorted[0] ?? null,
    worstPick: sorted[sorted.length - 1] ?? null,
    predictionCorrelation: correlation(
      rows.map((r) => r.predictedReturn),
      rows.map((r) => r.actualReturn),
    ),
    series,
    sectors: [...sectorMap.entries()]
      .map(([sector, rets]) => ({ sector, count: rets.length, avgReturn: mean(rets) }))
      .sort((a, b) => b.count - a.count),
  };
}

export function correlation(x: number[], y: number[]): number | null {
  if (x.length < 3) return null;
  const mx = mean(x);
  const my = mean(y);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < x.length; i++) {
    num += (x[i] - mx) * (y[i] - my);
    dx += (x[i] - mx) ** 2;
    dy += (y[i] - my) ** 2;
  }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : null;
}

/** Loads closed picks for the last `days` calendar days (or all time when omitted). */
export async function loadOutcomes(days?: number) {
  const { prisma } = await import("./prisma"); // lazy: keeps computeStats usable without a DB
  const where = {
    status: "CLOSED" as const,
    actualReturn: { not: null },
    ...(days ? { date: { gte: toDbDate(addDays(etParts().date, -days)) } } : {}),
  };
  const rows = await prisma.dailyPick.findMany({ where, orderBy: [{ date: "asc" }, { rank: "asc" }] });
  return {
    outcomes: rows.map((r): PickOutcome => ({
      date: fromDbDate(r.date),
      ticker: r.ticker,
      sector: r.sector,
      predictedReturn: r.predictedReturn,
      actualReturn: r.actualReturn!,
      confidenceScore: r.confidenceScore,
    })),
    hasSample: rows.some((r) => r.isSample),
  };
}
