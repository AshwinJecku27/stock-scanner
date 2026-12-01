/**
 * Polygon.io adapter — primary market-data source.
 * Docs: https://polygon.io/docs/stocks
 */
import { env } from "../env";
import { fetchJson } from "../http";
import type { Bar, Snapshot } from "../types";

const BASE = "https://api.polygon.io";

function url(path: string, params: Record<string, string | number | boolean> = {}) {
  const key = env.polygonKey();
  if (!key) throw new Error("POLYGON_API_KEY not set");
  const u = new URL(path.startsWith("http") ? path : BASE + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  u.searchParams.set("apiKey", key);
  return u.toString();
}

interface PgAgg { t: number; o: number; h: number; l: number; c: number; v: number; vw?: number }
interface PgSnapshotTicker {
  ticker: string;
  day?: PgAgg;
  prevDay?: PgAgg;
  min?: PgAgg & { av?: number };
  lastTrade?: { p: number };
}

const toBar = (a: PgAgg): Bar => ({ t: a.t, o: a.o, h: a.h, l: a.l, c: a.c, v: a.v, vw: a.vw });

function toSnapshot(t: PgSnapshotTicker): Snapshot | null {
  const prev = t.prevDay;
  if (!prev?.c) return null;
  const last = t.lastTrade?.p || t.min?.c || t.day?.c || prev.c;
  return {
    ticker: t.ticker,
    prevClose: prev.c,
    prevVolume: prev.v,
    lastPrice: last,
    todayVolume: t.day?.v ?? t.min?.av ?? 0,
    todayVwap: t.day?.vw || undefined,
  };
}

export const polygon = {
  enabled: () => !!env.polygonKey(),

  /** Full-market snapshot (OTC excluded by default). */
  async allSnapshots(): Promise<Snapshot[]> {
    const data = await fetchJson<{ tickers?: PgSnapshotTicker[] }>(
      url("/v2/snapshot/locale/us/markets/stocks/tickers", { include_otc: false }),
      { timeoutMs: 45_000 },
    );
    return (data.tickers ?? []).map(toSnapshot).filter((s): s is Snapshot => s !== null);
  },

  async snapshots(tickers: string[]): Promise<Snapshot[]> {
    const data = await fetchJson<{ tickers?: PgSnapshotTicker[] }>(
      url("/v2/snapshot/locale/us/markets/stocks/tickers", { tickers: tickers.join(",") }),
    );
    return (data.tickers ?? []).map(toSnapshot).filter((s): s is Snapshot => s !== null);
  },

  async dailyBars(ticker: string, from: string, to: string): Promise<Bar[]> {
    const data = await fetchJson<{ results?: PgAgg[] }>(
      url(`/v2/aggs/ticker/${encodeURIComponent(ticker)}/range/1/day/${from}/${to}`, {
        adjusted: true,
        sort: "asc",
        limit: 50000,
      }),
    );
    return (data.results ?? []).map(toBar);
  },

  /** Minute-multiple bars INCLUDING pre/post-market. */
  async intradayBars(ticker: string, from: string, to: string, minutes: number): Promise<Bar[]> {
    const data = await fetchJson<{ results?: PgAgg[] }>(
      url(`/v2/aggs/ticker/${encodeURIComponent(ticker)}/range/${minutes}/minute/${from}/${to}`, {
        adjusted: true,
        sort: "asc",
        limit: 50000,
      }),
    );
    return (data.results ?? []).map(toBar);
  },

  /** Every US stock's daily bar for one date (used by the full-market backtest). */
  async groupedDaily(date: string): Promise<Array<Bar & { ticker: string }>> {
    const data = await fetchJson<{ results?: Array<PgAgg & { T: string }> }>(
      url(`/v2/aggs/grouped/locale/us/market/stocks/${date}`, { adjusted: true, include_otc: false }),
      { timeoutMs: 45_000 },
    );
    return (data.results ?? []).map((r) => ({ ...toBar(r), ticker: r.T }));
  },

  /** Active common stocks on US exchanges (excludes ETFs, warrants, preferreds, OTC). */
  async commonStocks(): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    let next: string | null = url("/v3/reference/tickers", {
      market: "stocks",
      type: "CS",
      active: true,
      limit: 1000,
    });
    let pages = 0;
    while (next && pages < 20) {
      const data: { results?: Array<{ ticker: string; name: string }>; next_url?: string } =
        await fetchJson(next);
      for (const r of data.results ?? []) out.set(r.ticker, r.name);
      next = data.next_url ? url(data.next_url) : null;
      pages++;
    }
    return out;
  },

  /**
   * Prior-session options activity for an underlying, aggregated across the chain.
   * Requires an Options plan.
   */
  async optionsActivity(underlying: string) {
    let next: string | null = url(`/v3/snapshot/options/${encodeURIComponent(underlying)}`, { limit: 250 });
    let callVol = 0;
    let putVol = 0;
    let oi = 0;
    let pages = 0;
    while (next && pages < 8) {
      const data: {
        results?: Array<{ details?: { contract_type?: string }; day?: { volume?: number }; open_interest?: number }>;
        next_url?: string;
      } = await fetchJson(next);
      for (const r of data.results ?? []) {
        const v = r.day?.volume ?? 0;
        if (r.details?.contract_type === "call") callVol += v;
        else if (r.details?.contract_type === "put") putVol += v;
        oi += r.open_interest ?? 0;
      }
      next = data.next_url ? url(data.next_url) : null;
      pages++;
    }
    const total = callVol + putVol;
    if (total === 0) return null;
    return {
      callPutVolumeRatio: putVol > 0 ? callVol / putVol : callVol > 0 ? 10 : 1,
      optionsVolumeOiRatio: oi > 0 ? total / oi : null,
      optionsVolume: total,
    };
  },
};
