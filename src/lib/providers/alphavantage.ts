/**
 * Alpha Vantage adapter — NEWS_SENTIMENT fallback.
 * Docs: https://www.alphavantage.co/documentation/#news-sentiment
 * Free tier is 25 requests/day, so this is only used for the final shortlist.
 */
import { env } from "../env";
import { fetchJson } from "../http";

export const alphaVantage = {
  enabled: () => !!env.alphaVantageKey(),

  async newsSentiment(ticker: string, sinceIso: string) {
    const key = env.alphaVantageKey();
    if (!key) throw new Error("ALPHA_VANTAGE_API_KEY not set");
    // time_from format: YYYYMMDDTHHMM
    const timeFrom = sinceIso.replace(/[-:]/g, "").slice(0, 13);
    const u = `https://www.alphavantage.co/query?function=NEWS_SENTIMENT&tickers=${encodeURIComponent(
      ticker,
    )}&time_from=${timeFrom}&limit=50&apikey=${key}`;
    const data = await fetchJson<{
      feed?: Array<{
        title: string;
        ticker_sentiment?: Array<{ ticker: string; ticker_sentiment_score: string; relevance_score: string }>;
      }>;
      Information?: string;
      Note?: string;
    }>(u);
    if (!data.feed) throw new Error(data.Information ?? data.Note ?? "no feed");

    let weighted = 0;
    let weightSum = 0;
    const headlines: string[] = [];
    for (const item of data.feed) {
      const ts = item.ticker_sentiment?.find((t) => t.ticker === ticker);
      if (!ts) continue;
      const rel = Number(ts.relevance_score);
      weighted += Number(ts.ticker_sentiment_score) * rel;
      weightSum += rel;
      if (headlines.length < 5) headlines.push(item.title);
    }
    if (weightSum === 0) return null;
    // AV scores are roughly −0.35…+0.35 for strong sentiment; rescale to −1…+1
    const score = Math.max(-1, Math.min(1, (weighted / weightSum) / 0.35));
    return { sentiment: score, count: headlines.length, headlines };
  },
};
