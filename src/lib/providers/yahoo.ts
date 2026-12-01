/**
 * Yahoo Finance adapter (unofficial, keyless chart endpoint) — last-resort bar source.
 * This endpoint is undocumented and may change or rate-limit without notice;
 * do not rely on it as your only data source in production.
 */
import { env } from "../env";
import { fetchJson } from "../http";
import type { Bar } from "../types";

interface ChartResponse {
  chart: {
    result?: Array<{
      timestamp?: number[];
      indicators: { quote: Array<{ open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }> };
    }>;
    error?: { description: string } | null;
  };
}

async function chart(ticker: string, params: string): Promise<Bar[]> {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?${params}`;
  const data = await fetchJson<ChartResponse>(u, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; Daily5Stocks/1.0)" },
  });
  const r = data.chart.result?.[0];
  if (!r?.timestamp) throw new Error(data.chart.error?.description ?? "no data");
  const q = r.indicators.quote[0];
  const out: Bar[] = [];
  r.timestamp.forEach((ts, i) => {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i], v = q.volume[i];
    if (o == null || h == null || l == null || c == null) return;
    out.push({ t: ts * 1000, o, h, l, c, v: v ?? 0 });
  });
  return out;
}

export const yahoo = {
  enabled: () => env.yahooEnabled(),

  dailyBars(ticker: string, from: string, to: string) {
    const p1 = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000);
    const p2 = Math.floor(Date.parse(`${to}T23:59:59Z`) / 1000);
    return chart(ticker, `interval=1d&period1=${p1}&period2=${p2}`);
  },

  intradayBars(ticker: string, from: string, to: string, minutes: number) {
    const interval = minutes <= 1 ? "1m" : minutes <= 5 ? "5m" : minutes <= 15 ? "15m" : "30m";
    const p1 = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000);
    const p2 = Math.floor(Date.parse(`${to}T23:59:59Z`) / 1000);
    return chart(ticker, `interval=${interval}&period1=${p1}&period2=${p2}&includePrePost=true`);
  },
};
