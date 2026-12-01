/**
 * NewsAPI adapter — headline fallback, scored with the finance lexicon.
 * Docs: https://newsapi.org/docs/endpoints/everything
 * Note: NewsAPI's free "Developer" plan is not licensed for production use.
 */
import { env } from "../env";
import { fetchJson } from "../http";
import { lexiconSentiment } from "../sentiment";

export const newsApi = {
  enabled: () => !!env.newsApiKey(),

  async headlines(companyName: string, ticker: string, sinceIso: string) {
    const key = env.newsApiKey();
    if (!key) throw new Error("NEWSAPI_KEY not set");
    const shortName = companyName.replace(/,?\s+(Inc|Corp|Corporation|Ltd|plc|Holdings|Co)\.?$/i, "");
    const q = `"${shortName}" OR "${ticker}"`;
    const u = `https://newsapi.org/v2/everything?q=${encodeURIComponent(q)}&from=${sinceIso}&sortBy=publishedAt&language=en&pageSize=20&apiKey=${key}`;
    const data = await fetchJson<{ articles?: Array<{ title: string; description: string | null }> }>(u);
    const articles = data.articles ?? [];
    if (!articles.length) return null;
    const texts = articles.map((a) => `${a.title}. ${a.description ?? ""}`);
    return {
      sentiment: lexiconSentiment(texts),
      count: articles.length,
      headlines: articles.slice(0, 5).map((a) => a.title),
    };
  },
};
