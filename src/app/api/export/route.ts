/** GET /api/export?days=90 — CSV download of picks (all statuses). */
import { prisma } from "@/lib/prisma";
import { addDays, etParts, fromDbDate, toDbDate } from "@/lib/time";

export const dynamic = "force-dynamic";

const COLUMNS = [
  "date", "rank", "ticker", "company_name", "sector", "entry_price", "target_price", "stop_loss",
  "open_price", "close_price", "predicted_return", "actual_return", "confidence_score", "risk_rating",
  "composite_score", "status", "exit_reason", "is_sample", "reason",
] as const;

/** RFC 4180 quoting + neutralise spreadsheet formula injection. */
function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("days");
  const days = raw ? Number(raw) : NaN;
  const where = Number.isFinite(days) && days > 0 ? { date: { gte: toDbDate(addDays(etParts().date, -days)) } } : {};
  const rows = await prisma.dailyPick.findMany({ where, orderBy: [{ date: "desc" }, { rank: "asc" }] });
  const lines = [
    COLUMNS.join(","),
    ...rows.map((p) =>
      [
        fromDbDate(p.date), p.rank, p.ticker, p.companyName, p.sector, p.entryPrice, p.targetPrice, p.stopLoss,
        p.openPrice, p.closePrice, p.predictedReturn, p.actualReturn, p.confidenceScore, p.riskRating,
        p.compositeScore.toFixed(2), p.status, p.exitReason, p.isSample, p.reason,
      ].map(cell).join(","),
    ),
  ];
  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="daily5-picks-${etParts().date}.csv"`,
    },
  });
}
