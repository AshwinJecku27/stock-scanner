/**
 * The daily jobs.
 *
 *  generatePicks()  — 08:30 ET: screen → enrich → score → pick top 5 → store → alert
 *  closePicks()     — after 16:00 ET: replay the session with 1-min bars, record exits
 *
 * Both are idempotent so the duplicated DST-proof cron schedules are safe.
 */
import type { Prisma } from "@prisma/client";
import { deterministicAnalysis, enhanceWithClaude } from "./analysis";
import { env } from "./env";
import { dailyTechnicals, premarketFactors } from "./features";
import { mapLimit } from "./http";
import { publishAlerts } from "./notify";
import { prisma } from "./prisma";
import {
  anyQuoteProvider,
  commonStocks,
  dailyBars,
  finnhub,
  intradayBars,
  isEarlyClose,
  isTradingDay,
  marketSnapshots,
  newsFor,
  polygon,
  SECTOR_ETFS,
  sectorFromIndustry,
  snapshotsFor,
} from "./providers";
import { buildTradePlan, clamp, scoreCandidate, selectTop, simulateExit } from "./scoring";
import { getActiveWeights, getCalibration, getPreferences, type Preferences } from "./settings";
import {
  addDays,
  etParts,
  EXIT_TIME_MIN,
  MARKET_OPEN_MIN,
  previousTradingDay,
  toDbDate,
} from "./time";
import { emptyRawFactors, type RawFactors, type ScoredCandidate, type Snapshot } from "./types";

const MAX_WARNINGS = 60;
const SHORTLIST = 15;

/** Exclude warrants, units, rights, preferreds and other non-common lines when no reference list is available. */
const NON_COMMON = /[.\-^]|^[A-Z]{4}[WUR]$|^[A-Z]{3}[WUR]{2}$/;

export function passesLiquidity(s: Snapshot, prefs: Preferences, common: Map<string, string> | null) {
  if (common ? !common.has(s.ticker) : NON_COMMON.test(s.ticker)) return false;
  if (s.lastPrice < prefs.minPrice || s.prevClose < prefs.minPrice) return false;
  return s.prevClose * s.prevVolume >= prefs.minDollarVolume;
}

/** Pre-filter rank: pre-market participation (vs yesterday's full session) + gap. */
function prefilterScore(s: Snapshot) {
  const participation = (s.todayVolume * s.lastPrice) / Math.max(1, s.prevVolume * s.prevClose);
  const gap = s.lastPrice / s.prevClose - 1;
  return Math.log10(participation + 1e-4) + 8 * clamp(gap, -0.05, 0.12);
}

const changePct = (s?: Snapshot) => (s ? s.lastPrice / s.prevClose - 1 : null);

export interface GenerateResult {
  status: "created" | "exists" | "skipped" | "failed";
  date: string;
  tickers?: string[];
  message?: string;
  warnings?: string[];
}

export async function generatePicks(opts: { date?: string; force?: boolean; notify?: boolean } = {}): Promise<GenerateResult> {
  const date = opts.date ?? etParts().date;
  const warnings: string[] = [];

  if (!anyQuoteProvider()) {
    return { status: "failed", date, message: "No quote provider configured. Set POLYGON_API_KEY or Alpaca keys." };
  }
  if (!(await isTradingDay(date, warnings))) {
    return { status: "skipped", date, message: "Market closed today." };
  }
  const existing = await prisma.dailyPick.count({ where: { date: toDbDate(date), isSample: false } });
  if (existing > 0 && !opts.force) return { status: "exists", date, message: `${existing} picks already published.` };

  const run = await prisma.pickRun.create({ data: { date: toDbDate(date), kind: "generate", providersUsed: [], warnings: [] } });
  const providers = new Set<string>();

  try {
    const [prefs, { weights }, calibration] = await Promise.all([getPreferences(), getActiveWeights(), getCalibration()]);
    const prevDay = previousTradingDay(date);
    const histFrom = addDays(date, -160);

    // ── 1. Market context ───────────────────────────────────────────────
    const idx = await snapshotsFor(["SPY", "QQQ", ...new Set(Object.values(SECTOR_ETFS))], warnings);
    const spyBars = (await dailyBars("SPY", histFrom, prevDay, warnings)).filter((b) => etParts(b.t).date < date);
    const spySnap = idx.get("SPY");
    const spyTech = spyBars.length >= 30 ? dailyTechnicals(spyBars, spySnap?.lastPrice ?? spyBars.at(-1)!.c) : null;
    const market: Partial<RawFactors> = {
      spyChangePct: changePct(spySnap),
      qqqChangePct: changePct(idx.get("QQQ")),
      spyAboveSma20: spyTech?.aboveSma20 ?? null,
    };

    // ── 2. Universe + liquidity filter + pre-filter ─────────────────────
    const { snapshots, source } = await marketSnapshots(warnings);
    if (source) providers.add(source);
    const common = await commonStocks(date, warnings);
    const eligible = snapshots.filter((s) => passesLiquidity(s, prefs, common));
    const prefiltered = eligible
      .filter((s) => s.lastPrice / s.prevClose - 1 >= prefs.minGapPct)
      .sort((a, b) => prefilterScore(b) - prefilterScore(a))
      .slice(0, env.maxCandidates());

    if (!prefiltered.length) throw new Error(`No eligible candidates (universe ${snapshots.length}, eligible ${eligible.length}).`);

    // ── 3. Technical + volume enrichment ────────────────────────────────
    const stage1 = (
      await mapLimit(prefiltered, 5, async (s) => {
        const bars = (await dailyBars(s.ticker, histFrom, prevDay, warnings)).filter((b) => etParts(b.t).date < date);
        if (bars.length < 30) return null;
        const intraday = await intradayBars(s.ticker, addDays(date, -14), date, 30, warnings);
        const tech = dailyTechnicals(bars, s.lastPrice);
        const pm = premarketFactors(intraday, date, s.lastPrice);
        if (tech.avgDollarVolume !== null && tech.avgDollarVolume < prefs.minDollarVolume) return null;
        const raw: RawFactors = {
          ...emptyRawFactors(),
          ...market,
          ...tech,
          gapPct: s.lastPrice / s.prevClose - 1,
          rvol: pm.rvol,
          vwapDistancePct: pm.vwapDistancePct,
          premarketMomentumPct: pm.premarketMomentumPct,
        };
        return scoreCandidate(
          { ticker: s.ticker, companyName: common?.get(s.ticker) ?? s.ticker, sector: null, price: s.lastPrice, raw },
          weights,
        );
      })
    ).filter((c): c is ScoredCandidate => c !== null);

    // ── 4. Catalyst enrichment for the shortlist ────────────────────────
    const shortlist = [...stage1].sort((a, b) => b.composite - a.composite).slice(0, SHORTLIST);
    const earnings = finnhub.enabled()
      ? await finnhub.earningsOn(date).catch((e) => (warnings.push(`earnings: ${e.message}`), new Map()))
      : new Map();
    const sinceUnix = Math.floor(Date.parse(`${prevDay}T20:00:00Z`) / 1000); // ~prior close

    const finalists = await mapLimit(shortlist, 3, async (c) => {
      const raw: RawFactors = { ...c.raw };
      let { companyName, sector } = c;

      if (finnhub.enabled()) {
        providers.add("finnhub");
        const profile = await finnhub.profile(c.ticker).catch(() => null);
        if (profile) {
          companyName = profile.name || companyName;
          sector = sectorFromIndustry(profile.industry) ?? profile.industry ?? null;
        }
        const action = await finnhub.analystAction(c.ticker, sinceUnix).catch(() => null);
        raw.analystAction = action?.action ?? null;
        raw.analystFirm = action?.firm ?? null;
        raw.earningsToday = earnings.has(c.ticker);
        raw.earningsTiming = earnings.get(c.ticker) ?? null;
      }

      const etf = sector ? SECTOR_ETFS[sector] : undefined;
      raw.sectorEtf = etf ?? null;
      raw.sectorChangePct = etf ? changePct(idx.get(etf)) : null;

      const news = await newsFor(c.ticker, companyName, date, warnings);
      if (news.source) providers.add(news.source);
      raw.newsSentiment = news.sentiment;
      raw.newsCount = news.count;
      raw.headlines = news.headlines;

      if (polygon.enabled()) {
        const opt = await polygon.optionsActivity(c.ticker).catch((e) => {
          warnings.push(`options ${c.ticker}: ${e.message}`);
          return null;
        });
        if (opt) {
          providers.add("polygon-options");
          Object.assign(raw, opt);
        }
      }
      return scoreCandidate({ ticker: c.ticker, companyName, sector, price: c.price, raw }, weights);
    });

    // ── 5. Select, plan, explain ────────────────────────────────────────
    const top = selectTop(finalists, 5, prefs.maxPerSector);
    const planned = top.map((c) => {
      const plan = buildTradePlan(c, calibration);
      return { c, plan, base: deterministicAnalysis(c, plan) };
    });
    const analyses = prefs.useAiAnalysis ? await enhanceWithClaude(planned) : planned.map((p) => p.base);
    if (prefs.useAiAnalysis && process.env.ANTHROPIC_API_KEY) providers.add("anthropic");

    // ── 6. Persist ──────────────────────────────────────────────────────
    const dbDate = toDbDate(date);
    await prisma.$transaction(async (tx) => {
      if (opts.force) await tx.dailyPick.deleteMany({ where: { date: dbDate, isSample: false } });
      for (const [i, { c, plan }] of planned.entries()) {
        const a = analyses[i];
        const pick = await tx.dailyPick.create({
          data: {
            date: dbDate,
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
            weightsUsed: weights as unknown as Prisma.InputJsonValue,
            ...a,
            runId: run.id,
          },
        });
        if (prefs.paperTradeAuto) {
          await tx.paperTrade.create({
            data: {
              pickId: pick.id,
              ticker: c.ticker,
              date: dbDate,
              shares: Math.floor(prefs.paperTradeSize / plan.entryPrice),
            },
          });
        }
      }
    });

    await prisma.pickRun.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        universeSize: snapshots.length,
        candidatesScored: stage1.length,
        providersUsed: [...providers],
        warnings: warnings.slice(0, MAX_WARNINGS),
      },
    });

    // ── 7. Alerts ───────────────────────────────────────────────────────
    if (opts.notify !== false) {
      const alertResults = await publishAlerts(
        date,
        planned.map(({ c, plan }, i) => ({
          rank: i + 1,
          ticker: c.ticker,
          companyName: c.companyName,
          entryPrice: plan.entryPrice,
          targetPrice: plan.targetPrice,
          stopLoss: plan.stopLoss,
          confidenceScore: plan.confidence,
          riskRating: plan.riskRating,
          predictedReturn: plan.predictedReturn,
          reason: analyses[i].reason,
        })),
        prefs,
      );
      warnings.push(...alertResults);
    }

    return { status: "created", date, tickers: top.map((t) => t.ticker), warnings: warnings.slice(0, MAX_WARNINGS) };
  } catch (err) {
    const message = (err as Error).message;
    await prisma.pickRun.update({
      where: { id: run.id },
      data: { finishedAt: new Date(), error: message, warnings: warnings.slice(0, MAX_WARNINGS), providersUsed: [...providers] },
    });
    return { status: "failed", date, message, warnings: warnings.slice(0, MAX_WARNINGS) };
  }
}

/**
 * Replays the session on 1-minute bars: fill at the official open, then the first of
 * stop / target to trade, else exit at 15:55 ET (12:55 on early-close days).
 */
export async function closePicks(opts: { date?: string } = {}) {
  const date = opts.date ?? etParts().date;
  const warnings: string[] = [];
  const picks = await prisma.dailyPick.findMany({
    where: { date: toDbDate(date), status: "OPEN", isSample: false },
    include: { paperTrades: true },
  });
  if (!picks.length) return { status: "nothing-open", date, closed: 0 };

  const exitMin = isEarlyClose(date) ? 12 * 60 + 55 : EXIT_TIME_MIN;
  const staleCutoff = addDays(date, 3) < etParts().date; // give up after a few days of missing data
  let closed = 0;

  for (const p of picks) {
    const bars = (await intradayBars(p.ticker, date, date, 1, warnings)).filter((b) => {
      const e = etParts(b.t);
      return e.date === date && e.minutes >= MARKET_OPEN_MIN && e.minutes < exitMin;
    });
    if (!bars.length) {
      if (staleCutoff) await prisma.dailyPick.update({ where: { id: p.id }, data: { status: "VOID" } });
      continue;
    }
    const open = bars[0].o;
    const { exitPrice, reason } = simulateExit(bars, open, p.targetPrice, p.stopLoss);
    const actualReturn = exitPrice / open - 1;

    await prisma.$transaction([
      prisma.dailyPick.update({
        where: { id: p.id },
        data: { openPrice: open, closePrice: exitPrice, actualReturn, status: "CLOSED", exitReason: reason },
      }),
      ...p.paperTrades.map((t) =>
        prisma.paperTrade.update({
          where: { id: t.id },
          data: { entryPrice: open, exitPrice, pnl: t.shares * (exitPrice - open), status: "CLOSED" },
        }),
      ),
    ]);
    closed++;
  }

  await prisma.pickRun.create({
    data: {
      date: toDbDate(date),
      kind: "close",
      finishedAt: new Date(),
      candidatesScored: closed,
      providersUsed: [],
      warnings: warnings.slice(0, MAX_WARNINGS),
    },
  });
  return { status: "ok", date, closed, warnings };
}
