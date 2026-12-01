/**
 * Pick write-ups: reason, bull thesis, key risk, intraday strategy.
 *
 * Deterministic templates are always generated from the factor data, so every
 * pick has an explanation even without an LLM. If ANTHROPIC_API_KEY is set,
 * Claude rewrites them into tighter prose — constrained to the supplied numbers.
 */
import { env } from "./env";
import { fetchJson } from "./http";
import type { Analysis, ScoredCandidate, TradePlan } from "./types";
import { FACTOR_LABELS, FACTOR_KEYS } from "./types";

const pct = (x: number | null | undefined, d = 1) =>
  x === null || x === undefined ? "n/a" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;

export function deterministicAnalysis(c: ScoredCandidate, plan: TradePlan): Analysis {
  const r = c.raw;
  const drivers: string[] = [];
  if (r.rvol !== null && r.rvol >= 1.5) drivers.push(`strong pre-market volume (${r.rvol.toFixed(1)}x average)`);
  if (r.gapPct !== null && r.gapPct > 0.01) drivers.push(`a ${pct(r.gapPct)} gap up`);
  if (r.earningsToday) drivers.push("an earnings catalyst");
  if (r.analystAction === "upgrade") drivers.push(`an analyst upgrade${r.analystFirm ? ` from ${r.analystFirm}` : ""}`);
  if (r.newsSentiment !== null && r.newsSentiment > 0.2) drivers.push("positive news sentiment");
  if (r.callPutVolumeRatio !== null && r.callPutVolumeRatio > 1.8)
    drivers.push(`bullish options flow (call/put ${r.callPutVolumeRatio.toFixed(1)})`);
  if (r.sectorChangePct !== null && r.sectorChangePct > 0.003 && c.sector)
    drivers.push(`positive ${c.sector.toLowerCase()} sector momentum`);
  if (r.vwapDistancePct !== null && r.vwapDistancePct > 0) drivers.push("price holding above pre-market VWAP");
  if (!drivers.length) {
    const best = [...FACTOR_KEYS].sort((a, b) => c.scores[b] - c.scores[a])[0];
    drivers.push(`its ${FACTOR_LABELS[best].toLowerCase()} score (${c.scores[best].toFixed(0)}/100)`);
  }
  const reason = `${c.ticker} was selected due to ${joinList(drivers.slice(0, 3))}.`;

  const thesisBits: string[] = [];
  if (r.aboveSma20 && r.aboveSma50) thesisBits.push("trades above its 20- and 50-day averages");
  if (r.rsi14 !== null && r.rsi14 >= 50 && r.rsi14 <= 70) thesisBits.push(`has constructive momentum (RSI ${r.rsi14.toFixed(0)})`);
  if (r.macdHistRising) thesisBits.push("shows an improving MACD histogram");
  if (r.spyChangePct !== null && r.spyChangePct > 0) thesisBits.push("has a supportive broad-market tape");
  const bullThesis =
    `If buyers defend the opening range, ${c.ticker} ` +
    (thesisBits.length ? `${joinList(thesisBits)}, ` : "") +
    `giving room toward the ${plan.targetPrice.toFixed(2)} target (${pct(plan.targetPrice / plan.entryPrice - 1)}).`;

  let keyRisk: string;
  if (r.gapPct !== null && r.gapPct > 0.08) keyRisk = `Large gaps (${pct(r.gapPct)}) often partially fill in the first hour; a fade below pre-market VWAP would invalidate the setup.`;
  else if (r.rsi14 !== null && r.rsi14 > 75) keyRisk = `RSI of ${r.rsi14.toFixed(0)} is stretched — the move may already be priced in.`;
  else if (r.earningsToday) keyRisk = "Post-earnings volatility can reverse sharply once the conference call is digested.";
  else if (r.spyChangePct !== null && r.spyChangePct < 0) keyRisk = "Broad-market futures are soft; a risk-off open could drag the name down regardless of its own catalyst.";
  else if (c.coverage < 0.6) keyRisk = "Several data inputs were unavailable today, so the score rests on fewer signals than usual.";
  else keyRisk = `A break below the ${plan.stopLoss.toFixed(2)} stop would signal the momentum thesis has failed.`;

  const strategy =
    plan.riskRating === "HIGH"
      ? `Wait for the first 5–15 minutes to settle, then enter on a reclaim of the opening-range high. Use half size. Stop ${plan.stopLoss.toFixed(2)}, target ${plan.targetPrice.toFixed(2)}; exit any remainder by 15:55 ET.`
      : `Enter near the open around ${plan.entryPrice.toFixed(2)} if price holds above pre-market VWAP. Stop ${plan.stopLoss.toFixed(2)}, target ${plan.targetPrice.toFixed(2)}; trail the stop to break-even after +${(((plan.targetPrice / plan.entryPrice - 1) * 50)).toFixed(1)}% and exit by 15:55 ET.`;

  return { reason, bullThesis, keyRisk, strategy };
}

function joinList(xs: string[]) {
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/**
 * Optional LLM pass. Sends only the computed numbers and headlines; asks for strict JSON.
 * Falls back to the deterministic text on any error.
 */
export async function enhanceWithClaude(
  picks: Array<{ c: ScoredCandidate; plan: TradePlan; base: Analysis }>,
): Promise<Analysis[]> {
  const key = env.anthropicKey();
  if (!key || !picks.length) return picks.map((p) => p.base);

  const payload = picks.map(({ c, plan }) => ({
    ticker: c.ticker,
    company: c.companyName,
    sector: c.sector,
    compositeScore: +c.composite.toFixed(1),
    factorScores: Object.fromEntries(FACTOR_KEYS.map((k) => [k, +c.scores[k].toFixed(0)])),
    plan,
    data: { ...c.raw, headlines: c.raw.headlines.slice(0, 4) },
  }));

  const prompt = `You write concise pre-market notes for an educational stock-screening tool. For each stock below, write:
- reason: one sentence beginning "<TICKER> was selected due to", citing the 2–3 strongest data points with their numbers
- bullThesis: 1–2 sentences
- keyRisk: 1 sentence naming the most important thing that could go wrong today
- strategy: 1–2 sentences of intraday execution using the given entry, stop and target, exiting by 15:55 ET

Rules: use ONLY the numbers and headlines provided; do not invent facts, price levels, or news. Percentages in the data are decimals (0.034 = 3.4%). Do not promise returns. Return ONLY a JSON array of objects with keys ticker, reason, bullThesis, keyRisk, strategy.

DATA:
${JSON.stringify(payload)}`;

  try {
    const res = await fetchJson<{ content: Array<{ type: string; text?: string }> }>(
      "https://api.anthropic.com/v1/messages",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: env.anthropicModel(),
          max_tokens: 2000,
          messages: [{ role: "user", content: prompt }],
        }),
        timeoutMs: 60_000,
        retries: 1,
      },
    );
    const text = res.content.find((b) => b.type === "text")?.text ?? "";
    const json = text.slice(text.indexOf("["), text.lastIndexOf("]") + 1);
    const parsed = JSON.parse(json) as Array<Analysis & { ticker: string }>;
    return picks.map(({ c, base }) => {
      const a = parsed.find((p) => p.ticker === c.ticker);
      return a?.reason && a.bullThesis && a.keyRisk && a.strategy
        ? { reason: a.reason, bullThesis: a.bullThesis, keyRisk: a.keyRisk, strategy: a.strategy }
        : base;
    });
  } catch (err) {
    console.warn("[analysis] Claude enhancement failed, using templates:", (err as Error).message);
    return picks.map((p) => p.base);
  }
}
