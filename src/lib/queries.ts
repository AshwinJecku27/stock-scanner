/**
 * Read-side data access used by Server Components and API routes.
 */
import { prisma } from "./prisma";
import { etParts, fromDbDate, toDbDate } from "./time";

/** Picks for `date`, or the most recent published day on/before today. */
export async function getPicks(date?: string) {
  let target = date;
  if (!target) {
    const latest = await prisma.dailyPick.findFirst({
      where: { date: { lte: toDbDate(etParts().date) } },
      orderBy: [{ isSample: "asc" }, { date: "desc" }], // prefer real picks over sample rows
      select: { date: true },
    });
    if (!latest) return { date: null, picks: [], run: null };
    target = fromDbDate(latest.date);
  }
  const picks = await prisma.dailyPick.findMany({ where: { date: toDbDate(target) }, orderBy: { rank: "asc" } });
  const run = picks[0]?.runId ? await prisma.pickRun.findUnique({ where: { id: picks[0].runId } }) : null;
  return { date: target, picks, run };
}

export async function getPickDates(limit = 30) {
  const rows = await prisma.dailyPick.findMany({
    distinct: ["date"],
    select: { date: true },
    orderBy: { date: "desc" },
    take: limit,
  });
  return rows.map((r) => fromDbDate(r.date));
}

export type PickRow = Awaited<ReturnType<typeof getPicks>>["picks"][number];
