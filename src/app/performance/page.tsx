import Link from "next/link";
import type { Metadata } from "next";
import { DailyReturnsChart, EquityCurveChart, SectorChart, WinRateChart } from "@/components/charts/PerformanceCharts";
import { SampleBanner } from "@/components/SampleBanner";
import { StatTile } from "@/components/StatTile";
import { fmtNum, fmtPct, signTone } from "@/lib/format";
import { computeStats, loadOutcomes } from "@/lib/performance";
import { prisma } from "@/lib/prisma";
import { getActiveWeights } from "@/lib/settings";
import { FACTOR_KEYS, FACTOR_LABELS } from "@/lib/types";

export const metadata: Metadata = { title: "Performance" };
export const dynamic = "force-dynamic";

const RANGES = [
  { key: "30", label: "30D", days: 30 },
  { key: "90", label: "90D", days: 90 },
  { key: "365", label: "1Y", days: 365 },
  { key: "all", label: "All", days: undefined },
] as const;

export default async function PerformancePage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const { range = "90" } = await searchParams;
  const sel = RANGES.find((r) => r.key === range) ?? RANGES[1];

  const [current, last30, last90, weights, recent] = await Promise.all([
    loadOutcomes(sel.days),
    loadOutcomes(30),
    loadOutcomes(90),
    getActiveWeights(),
    prisma.dailyPick.findMany({ where: { status: "CLOSED" }, orderBy: [{ date: "desc" }, { rank: "asc" }], take: 25 }),
  ]);
  const s = computeStats(current.outcomes);
  const s30 = computeStats(last30.outcomes);
  const s90 = computeStats(last90.outcomes);

  return (
    <div className="space-y-6">
      {current.hasSample && <SampleBanner />}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label">Track record</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Performance</h1>
          <p className="mt-1 text-sm text-muted">
            Realised results: fill at the official open, exit at target / stop / 15:55 ET. No commissions or slippage deducted.
          </p>
        </div>
        {/* Filters live in one row above the charts */}
        <div className="flex items-center gap-2">
          <div role="tablist" aria-label="Date range" className="flex rounded-md border border-border p-0.5">
            {RANGES.map((r) => (
              <Link
                key={r.key}
                role="tab"
                aria-selected={r.key === sel.key}
                href={`/performance?range=${r.key}`}
                className={`num rounded px-3 py-1 text-xs ${r.key === sel.key ? "bg-accent text-white" : "text-muted hover:text-text"}`}
              >
                {r.label}
              </Link>
            ))}
          </div>
          <a href={`/api/export?days=${sel.days ?? ""}`} className="btn">
            Export CSV
          </a>
        </div>
      </div>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <StatTile label="Win rate" value={fmtPct(s.winRate, 1, false)} hint={`${s.picks} picks · ${s.days} days`} />
        <StatTile label="Avg daily return" value={fmtPct(s.avgDailyReturn)} tone={s.avgDailyReturn} />
        <StatTile label="Avg pick return" value={fmtPct(s.avgPickReturn)} tone={s.avgPickReturn} />
        <StatTile label="Total return" value={fmtPct(s.totalReturn)} tone={s.totalReturn} />
        <StatTile label="Sharpe (ann.)" value={fmtNum(s.sharpe)} />
        <StatTile label="Max drawdown" value={fmtPct(s.maxDrawdown ? -s.maxDrawdown : null)} />
      </section>

      {s.series.length ? (
        <>
          <EquityCurveChart series={s.series} />
          <div className="grid gap-4 lg:grid-cols-2">
            <DailyReturnsChart series={s.series} />
            <WinRateChart series={s.series} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <SectorChart sectors={s.sectors} />
            <PeriodTable rows={[["Last 30 days", s30], ["Last 90 days", s90]]} />
          </div>
        </>
      ) : (
        <div className="panel p-10 text-center text-sm text-muted">No closed picks in this range yet.</div>
      )}

      <section className="panel overflow-x-auto">
        <div className="flex items-center justify-between p-4">
          <h2 className="text-sm font-medium">Recent closed picks</h2>
          <p className="text-xs text-muted">
            Model weights: {FACTOR_KEYS.map((k) => `${FACTOR_LABELS[k].split(" ")[0]} ${(weights.weights[k] * 100).toFixed(0)}%`).join(" · ")}{" "}
            ({weights.source})
          </p>
        </div>
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-y border-border text-left">
            <tr className="label">
              {["Date", "Ticker", "Entry (open)", "Exit", "Exit via", "Predicted", "Actual", "Confidence"].map((h) => (
                <th key={h} className="px-4 py-2 font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {recent.map((p) => (
              <tr key={p.id} className="border-b border-border/60 last:border-0 hover:bg-panel-2">
                <td className="num px-4 py-2 text-muted">{p.date.toISOString().slice(0, 10)}</td>
                <td className="px-4 py-2 font-medium">
                  <Link href={`/stock/${p.ticker}?date=${p.date.toISOString().slice(0, 10)}`} className="hover:text-accent">{p.ticker}</Link>
                </td>
                <td className="num px-4 py-2">{fmtNum(p.openPrice)}</td>
                <td className="num px-4 py-2">{fmtNum(p.closePrice)}</td>
                <td className="px-4 py-2 text-xs text-muted">{p.exitReason?.toLowerCase() ?? "—"}</td>
                <td className="num px-4 py-2">{fmtPct(p.predictedReturn)}</td>
                <td className="num px-4 py-2">
                  <span aria-hidden style={{ color: signTone(p.actualReturn) }} className="mr-1 text-[10px]">
                    {(p.actualReturn ?? 0) >= 0 ? "▲" : "▼"}
                  </span>
                  {fmtPct(p.actualReturn)}
                </td>
                <td className="num px-4 py-2">{p.confidenceScore.toFixed(0)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function PeriodTable({ rows }: { rows: Array<[string, ReturnType<typeof computeStats>]> }) {
  return (
    <div className="panel p-4">
      <p className="mb-3 text-sm font-medium">Period summary</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="label text-left">
            <th className="py-1.5 font-normal">Period</th>
            <th className="py-1.5 font-normal">Win rate</th>
            <th className="py-1.5 font-normal">Avg/day</th>
            <th className="py-1.5 font-normal">Total</th>
            <th className="py-1.5 font-normal">Sharpe</th>
            <th className="py-1.5 font-normal">Pred. corr.</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, st]) => (
            <tr key={label} className="border-t border-border">
              <td className="py-2">{label}</td>
              <td className="num py-2">{fmtPct(st.winRate, 1, false)}</td>
              <td className="num py-2">{fmtPct(st.avgDailyReturn)}</td>
              <td className="num py-2">{fmtPct(st.totalReturn)}</td>
              <td className="num py-2">{fmtNum(st.sharpe)}</td>
              <td className="num py-2">{fmtNum(st.predictionCorrelation)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-muted">
        Pred. corr. = correlation between predicted and realised pick returns. Near zero means the expected-return estimate
        has no skill — treat it as an ATR-scaled guide, not a forecast.
      </p>
    </div>
  );
}
