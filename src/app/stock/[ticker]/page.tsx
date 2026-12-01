import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { FactorBarChart } from "@/components/charts/PerformanceCharts";
import { ConfidenceRing } from "@/components/ConfidenceRing";
import { Disclaimer } from "@/components/Disclaimer";
import { RiskBadge } from "@/components/RiskBadge";
import { fmtCompact, fmtNum, fmtPct, fmtPrice } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { formatLongDate, fromDbDate, toDbDate } from "@/lib/time";
import { FACTOR_KEYS, FACTOR_LABELS, type FactorScores, type RawFactors, type Weights } from "@/lib/types";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ ticker: string }>; searchParams: Promise<{ date?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { ticker } = await params;
  return { title: ticker.toUpperCase() };
}

export default async function StockPage({ params, searchParams }: Props) {
  const { ticker: raw } = await params;
  const { date } = await searchParams;
  const ticker = raw.toUpperCase();

  const pick = await prisma.dailyPick.findFirst({
    where: { ticker, ...(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { date: toDbDate(date) } : {}) },
    orderBy: { date: "desc" },
  });
  if (!pick) notFound();

  const history = await prisma.dailyPick.findMany({ where: { ticker }, orderBy: { date: "desc" }, take: 20 });
  const scores = pick.factorScores as unknown as FactorScores;
  const weights = pick.weightsUsed as unknown as Weights;
  const r = pick.rawFactors as unknown as RawFactors & { coverage?: number };
  const pickDate = fromDbDate(pick.date);

  const sections: Array<{ title: string; rows: Array<[string, string]> }> = [
    {
      title: "Technical",
      rows: [
        ["Gap vs prev close", fmtPct(r.gapPct)],
        ["Pre-market momentum", fmtPct(r.premarketMomentumPct)],
        ["Distance from pre-mkt VWAP", fmtPct(r.vwapDistancePct)],
        ["RSI (14)", fmtNum(r.rsi14, 1)],
        ["MACD histogram (÷ price)", r.macdHist === null ? "—" : `${(r.macdHist * 1000).toFixed(2)}‰ ${r.macdHistRising ? "rising" : "falling"}`],
        ["Above SMA 20 / 50", `${yn(r.aboveSma20)} / ${yn(r.aboveSma50)}`],
        ["SMA 20 slope / day", fmtPct(r.sma20SlopePct, 3)],
        ["ATR (14) % of price", fmtPct(r.atrPct, 2, false)],
      ],
    },
    {
      title: "Volume",
      rows: [
        ["Pre-market RVOL", r.rvol === null ? "—" : `${r.rvol.toFixed(2)}x`],
        ["20-day avg $ volume", r.avgDollarVolume === null ? "—" : `$${fmtCompact(r.avgDollarVolume)}`],
      ],
    },
    {
      title: "News & catalysts",
      rows: [
        ["News sentiment (−1…+1)", fmtNum(r.newsSentiment)],
        ["Articles (48h)", r.newsCount === null ? "—" : String(r.newsCount)],
        ["Earnings today", r.earningsToday === null ? "—" : r.earningsToday ? `Yes${r.earningsTiming ? ` (${r.earningsTiming})` : ""}` : "No"],
        ["Analyst action", r.analystAction ? `${r.analystAction}${r.analystFirm ? ` · ${r.analystFirm}` : ""}` : "None"],
      ],
    },
    {
      title: "Options (prior session)",
      rows: [
        ["Call / put volume", fmtNum(r.callPutVolumeRatio)],
        ["Volume / open interest", fmtNum(r.optionsVolumeOiRatio)],
        ["Contracts traded", r.optionsVolume === null ? "—" : fmtCompact(r.optionsVolume)],
      ],
    },
    {
      title: "Market",
      rows: [
        ["SPY pre-market", fmtPct(r.spyChangePct)],
        ["QQQ pre-market", fmtPct(r.qqqChangePct)],
        ["SPY above SMA 20", yn(r.spyAboveSma20)],
        [`Sector ETF${r.sectorEtf ? ` (${r.sectorEtf})` : ""}`, fmtPct(r.sectorChangePct)],
      ],
    },
  ];

  return (
    <div className="space-y-6">
      <Link href="/" className="text-sm text-muted hover:text-text">← Today&apos;s picks</Link>

      <header className="panel flex flex-wrap items-center gap-6 p-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="num text-3xl font-semibold">{pick.ticker}</h1>
            <RiskBadge risk={pick.riskRating} />
            <span className="rounded border border-border px-1.5 py-0.5 text-[11px] text-muted">#{pick.rank} · {formatLongDate(pickDate)}</span>
            {pick.isSample && <span className="rounded border border-dashed border-border px-1.5 py-0.5 text-[11px] text-muted">sample</span>}
          </div>
          <p className="mt-1 text-muted">{pick.companyName}{pick.sector ? ` · ${pick.sector}` : ""}</p>
        </div>
        <dl className="grid grid-cols-3 gap-x-8 gap-y-2 text-sm sm:grid-cols-6">
          <Kv k="Entry" v={fmtPrice(pick.entryPrice)} />
          <Kv k="Target" v={fmtPrice(pick.targetPrice)} />
          <Kv k="Stop" v={fmtPrice(pick.stopLoss)} />
          <Kv k="Exp. return" v={fmtPct(pick.predictedReturn)} />
          <Kv k="Score" v={pick.compositeScore.toFixed(1)} />
          <Kv k={pick.status === "CLOSED" ? "Actual" : "Status"} v={pick.status === "CLOSED" ? fmtPct(pick.actualReturn) : pick.status.toLowerCase()} />
        </dl>
        <ConfidenceRing value={pick.confidenceScore} size={72} />
      </header>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <FactorBarChart data={FACTOR_KEYS.map((k) => ({ factor: FACTOR_LABELS[k], score: scores[k], weight: weights[k] }))} />
          <div className="grid gap-4 sm:grid-cols-2">
            {sections.map((s) => (
              <div key={s.title} className="panel p-4">
                <p className="mb-2 text-sm font-medium">{s.title}</p>
                <dl className="space-y-1.5 text-sm">
                  {s.rows.map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4">
                      <dt className="text-muted">{k}</dt>
                      <dd className="num text-right">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
            <div className="panel p-4 text-sm">
              <p className="mb-2 font-medium">Data coverage</p>
              <p className="num text-2xl">{r.coverage !== undefined ? `${Math.round(r.coverage * 100)}%` : "—"}</p>
              <p className="mt-1 text-xs text-muted">Share of model inputs that were available. Missing inputs score neutral and reduce confidence.</p>
            </div>
          </div>
        </div>

        <aside className="space-y-4 lg:col-span-2">
          <Analysis title="Why it was selected" body={pick.reason} />
          <Analysis title="Bull thesis" body={pick.bullThesis} />
          <Analysis title="Key risk" body={pick.keyRisk} />
          <Analysis title="Suggested intraday strategy" body={pick.strategy} />
          {r.headlines?.length > 0 && (
            <div className="panel p-4">
              <p className="mb-2 text-sm font-medium">Recent headlines</p>
              <ul className="list-disc space-y-1 pl-4 text-sm text-muted">
                {r.headlines.map((h) => <li key={h}>{h}</li>)}
              </ul>
            </div>
          )}
          {history.length > 1 && (
            <div className="panel p-4">
              <p className="mb-2 text-sm font-medium">Previous appearances</p>
              <ul className="space-y-1 text-sm">
                {history.map((h) => (
                  <li key={h.id} className="flex justify-between">
                    <Link className="num text-muted hover:text-accent" href={`/stock/${ticker}?date=${fromDbDate(h.date)}`}>{fromDbDate(h.date)}</Link>
                    <span className="num">{h.status === "CLOSED" ? fmtPct(h.actualReturn) : h.status.toLowerCase()}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
      <Disclaimer />
    </div>
  );
}

const yn = (b: boolean | null | undefined) => (b === null || b === undefined ? "—" : b ? "Yes" : "No");

function Kv({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="label">{k}</dt>
      <dd className="num font-medium">{v}</dd>
    </div>
  );
}

function Analysis({ title, body }: { title: string; body: string }) {
  return (
    <div className="panel p-4">
      <p className="label mb-1.5">{title}</p>
      <p className="text-sm leading-relaxed">{body}</p>
    </div>
  );
}
