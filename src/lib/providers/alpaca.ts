/**
 * Alpaca Market Data adapter — fallback snapshots/bars, movers screener,
 * and the authoritative exchange calendar.
 * Docs: https://docs.alpaca.markets/reference
 */
import { env } from "../env";
import { fetchJson } from "../http";
import { etParts } from "../time";
import type { Bar, Snapshot } from "../types";

const DATA = "https://data.alpaca.markets";
const TRADING = "https://paper-api.alpaca.markets";

function headers() {
  const id = env.alpacaKeyId();
  const secret = env.alpacaSecret();
  if (!id || !secret) throw new Error("Alpaca keys not set");
  return { "APCA-API-KEY-ID": id, "APCA-API-SECRET-KEY": secret };
}

interface AlpBar { t: string; o: number; h: number; l: number; c: number; v: number; vw?: number }
const toBar = (b: AlpBar): Bar => ({ t: Date.parse(b.t), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, vw: b.vw });

async function multiBars(symbols: string[], timeframe: string, start: string, end: string) {
  const out: Record<string, Bar[]> = {};
  let token: string | undefined;
  let pages = 0;
  do {
    const u = new URL(`${DATA}/v2/stocks/bars`);
    u.searchParams.set("symbols", symbols.join(","));
    u.searchParams.set("timeframe", timeframe);
    u.searchParams.set("start", start);
    u.searchParams.set("end", end);
    u.searchParams.set("limit", "10000");
    u.searchParams.set("adjustment", "all");
    u.searchParams.set("feed", env.alpacaFeed());
    if (token) u.searchParams.set("page_token", token);
    const data = await fetchJson<{ bars: Record<string, AlpBar[]>; next_page_token?: string }>(u.toString(), {
      headers: headers(),
    });
    for (const [sym, bars] of Object.entries(data.bars ?? {})) {
      (out[sym] ??= []).push(...bars.map(toBar));
    }
    token = data.next_page_token;
    pages++;
  } while (token && pages < 20);
  return out;
}

export const alpaca = {
  enabled: () => !!(env.alpacaKeyId() && env.alpacaSecret()),

  async snapshots(tickers: string[]): Promise<Snapshot[]> {
    const today = etParts().date;
    const out: Snapshot[] = [];
    for (let i = 0; i < tickers.length; i += 200) {
      const chunk = tickers.slice(i, i + 200);
      const u = `${DATA}/v2/stocks/snapshots?symbols=${chunk.join(",")}&feed=${env.alpacaFeed()}`;
      const data = await fetchJson<
        Record<string, { latestTrade?: { p: number }; dailyBar?: AlpBar; prevDailyBar?: AlpBar }>
      >(u, { headers: headers() });
      for (const [ticker, s] of Object.entries(data)) {
        if (!s?.dailyBar?.c) continue;
        // Before the open, Alpaca's `dailyBar` is still the PREVIOUS session.
        const dailyIsToday = etParts(Date.parse(s.dailyBar.t)).date === today;
        const prev = dailyIsToday ? s.prevDailyBar : s.dailyBar;
        if (!prev?.c) continue;
        out.push({
          ticker,
          prevClose: prev.c,
          prevVolume: prev.v,
          lastPrice: s.latestTrade?.p ?? (dailyIsToday ? s.dailyBar.c : prev.c),
          todayVolume: dailyIsToday ? s.dailyBar.v : 0,
          todayVwap: dailyIsToday ? s.dailyBar.vw : undefined,
        });
      }
    }
    return out;
  },

  /** Candidate universe when Polygon isn't configured: most-actives + top movers. */
  async moversUniverse(): Promise<string[]> {
    const [actives, movers] = await Promise.all([
      fetchJson<{ most_actives?: Array<{ symbol: string }> }>(
        `${DATA}/v1beta1/screener/stocks/most-actives?by=volume&top=100`,
        { headers: headers() },
      ),
      fetchJson<{ gainers?: Array<{ symbol: string }> }>(`${DATA}/v1beta1/screener/stocks/movers?top=50`, {
        headers: headers(),
      }),
    ]);
    return [
      ...new Set([...(actives.most_actives ?? []), ...(movers.gainers ?? [])].map((x) => x.symbol)),
    ];
  },

  async dailyBars(ticker: string, from: string, to: string): Promise<Bar[]> {
    const res = await multiBars([ticker], "1Day", from, to);
    return res[ticker] ?? [];
  },

  async intradayBars(ticker: string, from: string, to: string, minutes: number): Promise<Bar[]> {
    // end is exclusive in RFC3339 — push to next-day midnight UTC
    const end = new Date(`${to}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    const res = await multiBars([ticker], `${minutes}Min`, `${from}T00:00:00Z`, end.toISOString());
    return res[ticker] ?? [];
  },

  /** Exchange calendar — returns the set of trading dates in range. */
  async tradingDays(start: string, end: string): Promise<Map<string, { open: string; close: string }>> {
    const data = await fetchJson<Array<{ date: string; open: string; close: string }>>(
      `${TRADING}/v2/calendar?start=${start}&end=${end}`,
      { headers: headers() },
    );
    return new Map(data.map((d) => [d.date, { open: d.open, close: d.close }]));
  },
};
