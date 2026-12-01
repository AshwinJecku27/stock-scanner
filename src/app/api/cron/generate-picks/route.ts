/**
 * GET /api/cron/generate-picks — called by Vercel Cron at 12:30 and 13:30 UTC on weekdays.
 * Only one of the two lands at 8:30 ET (depending on DST); the other is outside the window
 * and exits early. `?force=1` bypasses the time window and replaces today's picks.
 */
import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/auth";
import { generatePicks } from "@/lib/pipeline";
import { etParts } from "@/lib/time";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const WINDOW_START = 8 * 60 + 15; // 08:15 ET
const WINDOW_END = 9 * 60 + 25; // 09:25 ET

export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  const force = url.searchParams.get("force") === "1";
  const now = etParts();
  if (!force && (now.minutes < WINDOW_START || now.minutes > WINDOW_END)) {
    return NextResponse.json({ status: "skipped", reason: "outside 08:15–09:25 ET window", et: now });
  }
  const result = await generatePicks({ force, notify: url.searchParams.get("notify") !== "0" });
  return NextResponse.json(result, { status: result.status === "failed" ? 500 : 200 });
}
