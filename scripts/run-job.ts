/**
 * Run the daily jobs locally without the HTTP layer.
 *   npm run picks:generate -- --force --date=2026-12-01 --no-notify
 *   npm run picks:close -- --date=2026-12-01
 */
import { closePicks, generatePicks } from "../src/lib/pipeline";
import { prisma } from "../src/lib/prisma";

const [job, ...rest] = process.argv.slice(2);
const flags = Object.fromEntries(
  rest.map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"];
  }),
);

async function main() {
  if (job === "generate") {
    const r = await generatePicks({ date: flags.date, force: flags.force === "true", notify: flags["no-notify"] !== "true" });
    console.log(JSON.stringify(r, null, 2));
  } else if (job === "close") {
    console.log(JSON.stringify(await closePicks({ date: flags.date }), null, 2));
  } else {
    console.error("usage: run-job.ts generate|close [--date=YYYY-MM-DD] [--force] [--no-notify]");
    process.exit(1);
  }
}

main().finally(() => prisma.$disconnect());
