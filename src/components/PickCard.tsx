import Link from "next/link";
import { fmtPct, fmtPrice, signTone } from "@/lib/format";
import type { PickRow } from "@/lib/queries";
import { fromDbDate } from "@/lib/time";
import { FACTOR_KEYS, FACTOR_LABELS, type FactorScores } from "@/lib/types";
import { ConfidenceRing } from "./ConfidenceRing";
import { RiskBadge } from "./RiskBadge";

export function PickCard({ pick, currentPrice }: { pick: PickRow; currentPrice?: number | null }) {
  const scores = pick.factorScores as unknown as FactorScores;
  const targetPct = pick.targetPrice / pick.entryPrice - 1;
  const stopPct = pick.stopLoss / pick.entryPrice - 1;
  const closed = pick.status === "CLOSED";

  return (
    <article className="panel flex flex-col gap-4 p-4 transition-colors hover:border-accent/60">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="num text-xs text-muted">#{pick.rank}</span>
            <Link href={`/stock/${pick.ticker}?date=${fromDbDate(pick.date)}`} className="num text-2xl font-semibold hover:text-accent">
              {pick.ticker}
            </Link>
            <RiskBadge risk={pick.riskRating} />
          </div>
          <p className="truncate text-sm text-muted" title={pick.companyName}>
            {pick.companyName}
            {pick.sector ? ` · ${pick.sector}` : ""}
          </p>
        </div>
        <ConfidenceRing value={pick.confidenceScore} />
      </header>

      <dl className="grid grid-cols-3 gap-x-3 gap-y-3 text-sm">
        {closed ? (
          <Stat label="Exit" value={fmtPrice(pick.closePrice)} />
        ) : (
          <Stat
            label="Current"
            value={fmtPrice(currentPrice ?? pick.entryPrice)}
            sub={currentPrice ? fmtPct(currentPrice / pick.entryPrice - 1, 1) : "pre-mkt"}
          />
        )}
        <Stat label="Entry" value={fmtPrice(pick.entryPrice)} />
        <Stat
          label="Exp. return"
          value={fmtPct(pick.predictedReturn)}
          arrow={pick.predictedReturn}
        />
        <Stat label="Target" value={fmtPrice(pick.targetPrice)} sub={fmtPct(targetPct, 1)} />
        <Stat label="Stop" value={fmtPrice(pick.stopLoss)} sub={fmtPct(stopPct, 1)} />
        {closed ? (
          <Stat label="Actual" value={fmtPct(pick.actualReturn)} arrow={pick.actualReturn} sub={pick.exitReason?.toLowerCase()} />
        ) : (
          <Stat label="Score" value={pick.compositeScore.toFixed(0)} sub="/ 100" />
        )}
      </dl>

      {/* factor bars */}
      <div className="space-y-1.5" aria-label="Factor scores">
        {FACTOR_KEYS.map((k) => (
          <div key={k} className="grid grid-cols-[110px_1fr_28px] items-center gap-2 text-xs">
            <span className="truncate text-muted">{FACTOR_LABELS[k].replace(" Strength", "").replace(" Momentum", "")}</span>
            <div className="h-1.5 overflow-hidden rounded-full bg-panel-2">
              <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(scores[k])}%` }} />
            </div>
            <span className="num text-right text-muted">{Math.round(scores[k])}</span>
          </div>
        ))}
      </div>

      <p className="text-sm leading-relaxed">{pick.reason}</p>

      <Link href={`/stock/${pick.ticker}?date=${fromDbDate(pick.date)}`} className="mt-auto text-sm text-accent hover:underline">
        Full breakdown →
      </Link>
    </article>
  );
}

function Stat({ label, value, sub, arrow }: { label: string; value: string; sub?: string; arrow?: number | null }) {
  return (
    <div>
      <dt className="label">{label}</dt>
      <dd className="num mt-0.5 flex items-baseline gap-1 font-medium">
        {arrow !== undefined && arrow !== null && arrow !== 0 && (
          <span aria-hidden style={{ color: signTone(arrow) }} className="text-[10px]">
            {arrow > 0 ? "▲" : "▼"}
          </span>
        )}
        {value}
        {sub && <span className="text-xs font-normal text-muted">{sub}</span>}
      </dd>
    </div>
  );
}
