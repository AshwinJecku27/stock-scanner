import Link from "next/link";
import type { Metadata } from "next";
import { removeWatchlistAction } from "@/app/actions";
import { WatchlistAddForm } from "@/components/Forms";
import { fmtPct, fmtPrice } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { snapshotsFor } from "@/lib/providers";
import { fromDbDate } from "@/lib/time";
import type { Snapshot } from "@/lib/types";

export const metadata: Metadata = { title: "Watchlist" };
export const dynamic = "force-dynamic";

export default async function WatchlistPage() {
  const items = await prisma.watchlistItem.findMany({ orderBy: { createdAt: "asc" } });
  const tickers = items.map((i) => i.ticker);

  const [appearances, quotes] = await Promise.all([
    prisma.dailyPick.groupBy({
      by: ["ticker"],
      where: { ticker: { in: tickers } },
      _count: { _all: true },
      _avg: { actualReturn: true },
      _max: { date: true },
    }),
    tickers.length
      ? snapshotsFor(tickers, []).catch(() => new Map<string, Snapshot>())
      : Promise.resolve(new Map<string, Snapshot>()),
  ]);
  const byTicker = new Map<string, (typeof appearances)[number]>(appearances.map((a) => [a.ticker, a]));

  return (
    <div className="space-y-6">
      <div>
        <p className="label">Tracking</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Watchlist</h1>
        <p className="mt-1 text-sm text-muted">Tickers you follow, with live quotes and how often the model has picked them.</p>
      </div>
      <div className="panel p-4">
        <WatchlistAddForm />
      </div>
      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="border-b border-border">
            <tr className="label text-left">
              {["Ticker", "Last", "Chg vs prev close", "Times picked", "Last picked", "Avg pick return", "Note", ""].map((h) => (
                <th key={h} className="px-4 py-2 font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((i) => {
              const q = quotes.get(i.ticker);
              const a = byTicker.get(i.ticker);
              return (
                <tr key={i.id} className="border-b border-border/60 last:border-0">
                  <td className="num px-4 py-2 font-medium">
                    {a ? <Link href={`/stock/${i.ticker}`} className="hover:text-accent">{i.ticker}</Link> : i.ticker}
                  </td>
                  <td className="num px-4 py-2">{fmtPrice(q?.lastPrice)}</td>
                  <td className="num px-4 py-2">{q ? fmtPct(q.lastPrice / q.prevClose - 1) : "—"}</td>
                  <td className="num px-4 py-2">{a?._count._all ?? 0}</td>
                  <td className="num px-4 py-2 text-muted">{a?._max.date ? fromDbDate(a._max.date) : "—"}</td>
                  <td className="num px-4 py-2">{fmtPct(a?._avg.actualReturn ?? null)}</td>
                  <td className="px-4 py-2 text-muted">{i.note ?? ""}</td>
                  <td className="px-4 py-2 text-right">
                    <form action={removeWatchlistAction}>
                      <input type="hidden" name="ticker" value={i.ticker} />
                      <button className="text-xs text-muted underline hover:text-text" aria-label={`Remove ${i.ticker}`}>Remove</button>
                    </form>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!items.length && <p className="p-6 text-center text-sm text-muted">Your watchlist is empty.</p>}
      </div>
    </div>
  );
}
