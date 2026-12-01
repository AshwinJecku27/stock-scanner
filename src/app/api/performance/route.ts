/** GET /api/performance?days=90 — aggregate stats + daily series. */
import { NextResponse } from "next/server";
import { computeStats, loadOutcomes } from "@/lib/performance";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("days");
  const days = raw ? Math.min(3650, Math.max(1, Number(raw) || 90)) : undefined;
  const { outcomes, hasSample } = await loadOutcomes(days);
  return NextResponse.json({ range: days ?? "all", hasSample, ...computeStats(outcomes) });
}
