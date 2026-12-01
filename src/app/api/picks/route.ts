/** GET /api/picks?date=YYYY-MM-DD — public JSON feed of a day's picks (latest if omitted). */
import { NextResponse } from "next/server";
import { getPicks } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date") ?? undefined;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "bad date" }, { status: 400 });
  const { date: d, picks } = await getPicks(date);
  return NextResponse.json({
    date: d,
    disclaimer: "Educational only — not financial advice.",
    picks: picks.map((p) => ({
      rank: p.rank,
      ticker: p.ticker,
      companyName: p.companyName,
      sector: p.sector,
      entryPrice: p.entryPrice,
      targetPrice: p.targetPrice,
      stopLoss: p.stopLoss,
      predictedReturn: p.predictedReturn,
      confidenceScore: p.confidenceScore,
      riskRating: p.riskRating,
      compositeScore: p.compositeScore,
      factorScores: p.factorScores,
      reason: p.reason,
      bullThesis: p.bullThesis,
      keyRisk: p.keyRisk,
      strategy: p.strategy,
      status: p.status,
      openPrice: p.openPrice,
      closePrice: p.closePrice,
      actualReturn: p.actualReturn,
      isSample: p.isSample,
    })),
  });
}
