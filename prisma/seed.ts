/**
 * Seed script — demo data so the UI has something to show before real runs exist.
 *
 *   npm run db:seed              # default weights + preferences + 90 sessions of SAMPLE picks
 *   npm run db:seed -- --clear   # delete all sample rows (keeps real picks)
 *   npm run db:seed -- --config-only
 *
 * Every generated pick has is_sample = true and the UI labels it as sample data.
 * Sample outcomes are random noise around zero — they are NOT a performance claim.
 */
import { PrismaClient, type Prisma } from "@prisma/client";
import { deterministicAnalysis } from "../src/lib/analysis";
import { mulberry32 } from "../src/lib/backtest";
import { buildTradePlan, scoreCandidate, selectTop } from "../src/lib/scoring";
import { addDays, etParts, isTradingDayStatic, latestTradingDay, toDbDate } from "../src/lib/time";
import { DEFAULT_WEIGHTS, emptyRawFactors, type RawFactors } from "../src/lib/types";
import { SECTOR_ETFS } from "../src/lib/providers";
import { BACKTEST_UNIVERSE } from "../src/lib/universe";

const prisma = new PrismaClient();
const args = new Set(process.argv.slice(2));
const rand = mulberry32(20261130);
const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

const NAMES: Record<string, string> = {
  NVDA: "NVIDIA Corp", AMD: "Advanced Micro Devices", AAPL: "Apple Inc", MSFT: "Microsoft Corp", TSLA: "Tesla Inc",
  META: "Meta Platforms", AMZN: "Amazon.com Inc", GOOGL: "Alphabet Inc", PLTR: "Palantir Technologies", COIN: "Coinbase Global",
  JPM: "JPMorgan Chase", XOM: "Exxon Mobil", LLY: "Eli Lilly", MU: "Micron Technology", AVGO: "Broadcom Inc",
};

const HEADLINES = [
  "%s shares rise after quarterly results beat estimates",
  "Analyst raises %s price target citing strong demand",
  "%s expands partnership, stock climbs in pre-market",
  "%s guidance tops expectations as growth accelerates",
  "Options traders pile into %s calls ahead of the open",
];

function randomRaw(ticker: string, sector: string): RawFactors {
  const gap = 0.005 + Math.abs(gauss()) * 0.03;
  return {
    ...emptyRawFactors(),
    gapPct: gap,
    premarketMomentumPct: gauss() * 0.01 + 0.003,
    vwapDistancePct: gauss() * 0.004 + 0.002,
    rsi14: 45 + rand() * 35,
    macdHist: gauss() * 0.002 + 0.0005,
    macdHistRising: rand() > 0.4,
    aboveSma20: rand() > 0.3,
    aboveSma50: rand() > 0.35,
    sma20SlopePct: gauss() * 0.002 + 0.0008,
    atrPct: 0.015 + rand() * 0.045,
    rvol: 1 + Math.abs(gauss()) * 3,
    avgDollarVolume: 5e7 + rand() * 4e9,
    newsSentiment: Math.max(-1, Math.min(1, gauss() * 0.35 + 0.15)),
    newsCount: Math.floor(rand() * 12),
    headlines: [HEADLINES[Math.floor(rand() * HEADLINES.length)].replace("%s", ticker)],
    earningsToday: rand() < 0.12,
    earningsTiming: null,
    analystAction: rand() < 0.15 ? "upgrade" : rand() < 0.05 ? "downgrade" : null,
    analystFirm: null,
    callPutVolumeRatio: Math.exp(gauss() * 0.5 + 0.2),
    optionsVolumeOiRatio: rand() * 0.8,
    optionsVolume: Math.floor(rand() * 400_000),
    spyChangePct: gauss() * 0.004,
    qqqChangePct: gauss() * 0.005,
    spyAboveSma20: rand() > 0.35,
    sectorEtf: SECTOR_ETFS[sector] ?? null,
    sectorChangePct: gauss() * 0.006,
  };
}

async function seedConfig() {
  if (!(await prisma.factorWeights.findFirst({ where: { active: true } }))) {
    await prisma.factorWeights.create({ data: { ...DEFAULT_WEIGHTS, source: "default", active: true, notes: "Spec weights" } });
  }
  await prisma.setting.upsert({ where: { key: "preferences" }, create: { key: "preferences", value: {} }, update: {} });
  await prisma.watchlistItem.createMany({
    data: ["NVDA", "AAPL", "TSLA"].map((ticker) => ({ ticker, note: "Sample watchlist" })),
    skipDuplicates: true,
  });
}

async function seedPicks(sessions = 90) {
  const tickers = Object.keys(BACKTEST_UNIVERSE);
  const today = etParts().date;
  const days: string[] = [];
  for (let d = latestTradingDay(today); days.length < sessions; d = addDays(d, -1)) if (isTradingDayStatic(d)) days.push(d);
  days.reverse();

  let created = 0;
  for (const date of days) {
    const isToday = date === today;
    const pool = Array.from({ length: 25 }, () => pick(tickers));
    const candidates = [...new Set(pool)].map((t) => {
      const sector = BACKTEST_UNIVERSE[t];
      return scoreCandidate(
        { ticker: t, companyName: NAMES[t] ?? `${t} Inc`, sector, price: 20 + rand() * 480, raw: randomRaw(t, sector) },
        DEFAULT_WEIGHTS,
      );
    });
    const top = selectTop(candidates, 5, 2);

    for (const [i, c] of top.entries()) {
      const plan = buildTradePlan(c);
      const a = deterministicAnalysis(c, plan);
      // Sample outcome: noise around a near-zero mean (no implied edge), clipped to the stop/target.
      const open = plan.entryPrice * (1 + gauss() * 0.004);
      const raw = gauss() * (c.raw.atrPct ?? 0.03) * 0.6;
      let exit = open * (1 + raw);
      let exitReason: "TARGET" | "STOP" | "CLOSE" = "CLOSE";
      if (exit >= plan.targetPrice) {
        exit = plan.targetPrice;
        exitReason = "TARGET";
      } else if (exit <= plan.stopLoss) {
        exit = plan.stopLoss;
        exitReason = "STOP";
      }

      await prisma.dailyPick.upsert({
        where: { date_ticker: { date: toDbDate(date), ticker: c.ticker } },
        update: {},
        create: {
          date: toDbDate(date),
          ticker: c.ticker,
          rank: i + 1,
          companyName: c.companyName,
          sector: c.sector,
          entryPrice: plan.entryPrice,
          targetPrice: plan.targetPrice,
          stopLoss: plan.stopLoss,
          predictedReturn: plan.predictedReturn,
          confidenceScore: plan.confidence,
          riskRating: plan.riskRating,
          compositeScore: c.composite,
          factorScores: c.scores as unknown as Prisma.InputJsonValue,
          rawFactors: { ...c.raw, coverage: c.coverage } as unknown as Prisma.InputJsonValue,
          weightsUsed: DEFAULT_WEIGHTS as unknown as Prisma.InputJsonValue,
          ...a,
          isSample: true,
          ...(isToday
            ? { status: "OPEN" as const }
            : {
                status: "CLOSED" as const,
                openPrice: +open.toFixed(2),
                closePrice: +exit.toFixed(2),
                actualReturn: exit / open - 1,
                exitReason,
              }),
        },
      });
      created++;
    }
  }
  console.log(`Seeded ${created} SAMPLE picks across ${days.length} sessions.`);
}

async function main() {
  if (args.has("--clear")) {
    const r = await prisma.dailyPick.deleteMany({ where: { isSample: true } });
    console.log(`Deleted ${r.count} sample picks.`);
    return;
  }
  await seedConfig();
  console.log("Seeded default weights, preferences and watchlist.");
  if (!args.has("--config-only")) await seedPicks();
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
