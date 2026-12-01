import type { Metadata } from "next";
import { cancelPaperTradeAction, paperTradeAction } from "@/app/actions";
import { StatTile } from "@/components/StatTile";
import { fmtPct, fmtPrice } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { getPicks } from "@/lib/queries";
import { fromDbDate } from "@/lib/time";

export const metadata: Metadata = { title: "Paper Trading" };
export const dynamic = "force-dynamic";

const usd = (x: number | null | undefined) =>
  x === null || x === undefined ? "—" : x.toLocaleString("en-US", { style: "currency", currency: "USD" });

export default async function PaperPage() {
  const [{ picks }, trades] = await Promise.all([
    getPicks(),
    prisma.paperTrade.findMany({ orderBy: [{ date: "desc" }, { createdAt: "asc" }], take: 200, include: { pick: true } }),
  ]);
  const closed = trades.filter((t) => t.status === "CLOSED" && t.pnl !== null);
  const pnl = closed.reduce((s, t) => s + (t.pnl ?? 0), 0);
  const deployed = closed.reduce((s, t) => s + t.shares * (t.entryPrice ?? 0), 0);
  const wins = closed.filter((t) => (t.pnl ?? 0) > 0).length;
  const tradedIds = new Set(trades.map((t) => t.pickId));
  const openPicks = picks.filter((p) => p.status === "OPEN" && !tradedIds.has(p.id));

  return (
    <div className="space-y-6">
      <div>
        <p className="label">Simulation</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Paper trading</h1>
        <p className="mt-1 text-sm text-muted">
          Virtual positions fill at the official open and exit by the same rules as the track record. No real money is involved.
        </p>
      </div>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Realised P&L" value={usd(pnl)} tone={pnl} />
        <StatTile label="Return on capital" value={fmtPct(deployed ? pnl / deployed : null)} tone={pnl} hint="P&L ÷ capital deployed" />
        <StatTile label="Win rate" value={fmtPct(closed.length ? wins / closed.length : null, 1, false)} hint={`${closed.length} closed trades`} />
        <StatTile label="Open positions" value={String(trades.filter((t) => t.status === "OPEN").length)} />
      </section>

      {openPicks.length > 0 && (
        <section className="panel p-4">
          <h2 className="mb-3 text-sm font-medium">Paper-trade today&apos;s picks</h2>
          <div className="flex flex-wrap gap-3">
            {openPicks.map((p) => (
              <form key={p.id} action={paperTradeAction} className="flex items-center gap-2 rounded-md border border-border p-2">
                <input type="hidden" name="pickId" value={p.id} />
                <span className="num font-medium">{p.ticker}</span>
                <span className="num text-xs text-muted">@ {fmtPrice(p.entryPrice)}</span>
                <input name="dollars" type="number" defaultValue={10000} step={500} min={100} className="num w-24" aria-label={`Dollar amount for ${p.ticker}`} />
                <button className="btn btn-primary">Buy</button>
              </form>
            ))}
          </div>
        </section>
      )}

      <section className="panel overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-border">
            <tr className="label text-left">
              {["Date", "Ticker", "Shares", "Entry", "Exit", "Return", "P&L", "Status", ""].map((h) => (
                <th key={h} className="px-4 py-2 font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {trades.map((t) => (
              <tr key={t.id} className="border-b border-border/60 last:border-0">
                <td className="num px-4 py-2 text-muted">{fromDbDate(t.date)}</td>
                <td className="num px-4 py-2 font-medium">{t.ticker}</td>
                <td className="num px-4 py-2">{t.shares}</td>
                <td className="num px-4 py-2">{fmtPrice(t.entryPrice ?? t.pick.entryPrice)}{t.entryPrice ? "" : "*"}</td>
                <td className="num px-4 py-2">{fmtPrice(t.exitPrice)}</td>
                <td className="num px-4 py-2">{t.entryPrice && t.exitPrice ? fmtPct(t.exitPrice / t.entryPrice - 1) : "—"}</td>
                <td className="num px-4 py-2">{usd(t.pnl)}</td>
                <td className="px-4 py-2 text-xs text-muted">{t.status.toLowerCase()}</td>
                <td className="px-4 py-2 text-right">
                  {t.status === "OPEN" && (
                    <form action={cancelPaperTradeAction}>
                      <input type="hidden" name="id" value={t.id} />
                      <button className="text-xs text-muted underline hover:text-text">Cancel</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!trades.length && <p className="p-6 text-center text-sm text-muted">No paper trades yet.</p>}
        <p className="px-4 pb-3 text-xs text-muted">* planned entry; replaced by the official open when the close job runs.</p>
      </section>
    </div>
  );
}
