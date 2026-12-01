/**
 * Finnhub adapter — earnings calendar, analyst actions, company news,
 * news sentiment, and company profile (sector/industry).
 * Docs: https://finnhub.io/docs/api
 * Note: /stock/upgrade-downgrade and /news-sentiment are premium endpoints;
 * failures there degrade gracefully to other sources.
 */
import { env } from "../env";
import { fetchJson, rateLimiter } from "../http";

const BASE = "https://finnhub.io/api/v1";
// Free tier: 60 calls/min → ~1 call / 1.05s keeps us safely under.
const limit = rateLimiter(1050);

function get<T>(path: string, params: Record<string, string>) {
  const key = env.finnhubKey();
  if (!key) throw new Error("FINNHUB_API_KEY not set");
  const u = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("token", key);
  return limit(() => fetchJson<T>(u.toString()));
}

export const finnhub = {
  enabled: () => !!env.finnhubKey(),

  async earningsOn(date: string): Promise<Map<string, "bmo" | "amc" | "dmh" | null>> {
    const data = await get<{ earningsCalendar?: Array<{ symbol: string; hour?: string }> }>(
      "/calendar/earnings",
      { from: date, to: date },
    );
    const out = new Map<string, "bmo" | "amc" | "dmh" | null>();
    for (const e of data.earningsCalendar ?? []) {
      const h = e.hour === "bmo" || e.hour === "amc" || e.hour === "dmh" ? e.hour : null;
      out.set(e.symbol, h);
    }
    return out;
  },

  /** Most recent analyst action since `sinceUnix` (seconds). */
  async analystAction(ticker: string, sinceUnix: number) {
    const data = await get<
      Array<{ gradeTime: number; action: string; company: string; fromGrade: string; toGrade: string }>
    >("/stock/upgrade-downgrade", { symbol: ticker });
    const recent = (data ?? [])
      .filter((d) => d.gradeTime >= sinceUnix)
      .sort((a, b) => b.gradeTime - a.gradeTime)[0];
    if (!recent) return null;
    const action =
      recent.action === "up" ? "upgrade" : recent.action === "down" ? "downgrade" : recent.action === "init" ? "init" : null;
    return action ? { action: action as "upgrade" | "downgrade" | "init", firm: recent.company } : null;
  },

  async companyNews(ticker: string, from: string, to: string) {
    const data = await get<Array<{ headline: string; summary: string; datetime: number; source: string }>>(
      "/company-news",
      { symbol: ticker, from, to },
    );
    return (data ?? []).sort((a, b) => b.datetime - a.datetime);
  },

  /** Premium: bullish/bearish % from Finnhub's own model, mapped to −1…+1. */
  async newsSentiment(ticker: string): Promise<number | null> {
    const data = await get<{ sentiment?: { bullishPercent: number; bearishPercent: number } }>(
      "/news-sentiment",
      { symbol: ticker },
    );
    if (!data.sentiment) return null;
    return data.sentiment.bullishPercent - data.sentiment.bearishPercent;
  },

  async profile(ticker: string): Promise<{ name: string; industry: string } | null> {
    const data = await get<{ name?: string; finnhubIndustry?: string }>("/stock/profile2", { symbol: ticker });
    return data.name ? { name: data.name, industry: data.finnhubIndustry ?? "" } : null;
  },
};
