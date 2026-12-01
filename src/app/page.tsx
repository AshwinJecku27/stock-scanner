import Link from "next/link";
import { Disclaimer } from "@/components/Disclaimer";
import { PickCard } from "@/components/PickCard";
import { SampleBanner } from "@/components/SampleBanner";
import { StatTile } from "@/components/StatTile";
import { fmtPct } from "@/lib/format";
import { computeStats, loadOutcomes } from "@/lib/performance";
import { snapshotsFor } from "@/lib/providers";
import { getPicks } from "@/lib/queries";
import { etParts, formatLongDate } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [{ date, picks, run }, perf] = await Promise.all([getPicks(), loadOutcomes(30)]);
  const stats = computeStats(perf.outcomes);
  const today = etParts().date;
  const isSample = picks.some((p) => p.isSample);

  // Live quotes for open picks (best-effort; cards fall back to the entry price).
  let quotes = new Map<string, number>();
  if (picks.length && picks.some((p) => p.status === "OPEN")) {
    try {
      const snaps = await snapshotsFor(picks.map((p) => p.ticker), []);
      quotes = new Map([...snaps].map(([t, s]) => [t, s.lastPrice]));
    } catch {
      /* no provider configured */
    }
  }

  return (
    <div className="space-y-6">
      {isSample && <SampleBanner />}

      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label">{date === today ? "Today's picks" : date ? "Latest picks" : "No picks yet"}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            {date ? formatLongDate(date) : "Waiting for the first run"}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Buy-at-open / sell-before-close ideas, ranked by a 5-factor model. Screened at 8:30 AM ET.
            {run?.finishedAt && (
              <>
                {" "}
                Universe {run.universeSize.toLocaleString()} · scored {run.candidatesScored} · sources{" "}
                {run.providersUsed.join(", ") || "—"}
              </>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/performance" className="btn">
            Track record
          </Link>
          <a href="/api/export?days=90" className="btn">
            Export CSV
          </a>
        </div>
      </section>

      {picks.length ? (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
          {picks.map((p) => (
            <PickCard key={p.id} pick={p} currentPrice={quotes.get(p.ticker) ?? null} />
          ))}
        </section>
      ) : (
        <EmptyState />
      )}

      <section aria-label="Last 30 days" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Win rate · 30d" value={fmtPct(stats.winRate, 1, false)} hint={`${stats.picks} closed picks`} />
        <StatTile label="Avg daily return · 30d" value={fmtPct(stats.avgDailyReturn)} tone={stats.avgDailyReturn} />
        <StatTile label="Avg pick return · 30d" value={fmtPct(stats.avgPickReturn)} tone={stats.avgPickReturn} />
        <StatTile label="Cumulative · 30d" value={fmtPct(stats.totalReturn)} tone={stats.totalReturn} hint="equal-weight, compounded" />
      </section>

      <Disclaimer />
    </div>
  );
}

function EmptyState() {
  return (
    <div className="panel grid place-items-center gap-3 px-6 py-16 text-center">
      <p className="text-lg font-medium">No picks have been published yet.</p>
      <p className="max-w-lg text-sm text-muted">
        Add your data-provider keys, then either wait for the 8:30 AM ET scheduled run or trigger one from Settings. For a
        demo, run <code className="num">npm run db:seed</code> to load clearly-labelled sample data.
      </p>
      <Link href="/settings" className="btn btn-primary">
        Open settings
      </Link>
    </div>
  );
}
