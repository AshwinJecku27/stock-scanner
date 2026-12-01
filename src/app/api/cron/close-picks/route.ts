/**
 * GET /api/cron/close-picks — called after the close (20:10 and 21:10 UTC).
 * Idempotent: only OPEN picks are processed. `?date=YYYY-MM-DD` closes a past session.
 */
import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/auth";
import { closePicks } from "@/lib/pipeline";
import { etParts, MARKET_CLOSE_MIN } from "@/lib/time";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const date = new URL(req.url).searchParams.get("date") ?? undefined;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "bad date" }, { status: 400 });
  const now = etParts();
  if (!date && now.minutes < MARKET_CLOSE_MIN + 5) {
    return NextResponse.json({ status: "skipped", reason: "market not closed yet", et: now });
  }
  return NextResponse.json(await closePicks({ date }));
}
