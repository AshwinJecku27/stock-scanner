/**
 * Static liquid universe (with sectors) used by the per-ticker backtest mode.
 * WARNING: a hand-picked list of today's large caps has survivorship bias —
 * it excludes names that collapsed or were delisted. Prefer `--mode=grouped`
 * (full-market Polygon grouped bars) for a realistic test when you have a paid plan.
 */
export const BACKTEST_UNIVERSE: Record<string, string> = {
  // Technology
  AAPL: "Technology", MSFT: "Technology", ORCL: "Technology", CRM: "Technology", ADBE: "Technology",
  NOW: "Technology", INTU: "Technology", PLTR: "Technology", SNOW: "Technology", PANW: "Technology",
  CRWD: "Technology", NET: "Technology", DDOG: "Technology", SHOP: "Technology", UBER: "Technology",
  ANET: "Technology", DELL: "Technology", HPE: "Technology", IBM: "Technology", APP: "Technology",
  // Semiconductors
  NVDA: "Semiconductors", AMD: "Semiconductors", AVGO: "Semiconductors", INTC: "Semiconductors",
  MU: "Semiconductors", QCOM: "Semiconductors", TSM: "Semiconductors", AMAT: "Semiconductors",
  LRCX: "Semiconductors", KLAC: "Semiconductors", MRVL: "Semiconductors", ARM: "Semiconductors",
  SMCI: "Semiconductors", ON: "Semiconductors", TXN: "Semiconductors",
  // Communication
  GOOGL: "Communication", META: "Communication", NFLX: "Communication", DIS: "Communication",
  T: "Communication", VZ: "Communication", ROKU: "Communication", SNAP: "Communication", PINS: "Communication",
  // Consumer Discretionary
  AMZN: "Consumer Discretionary", TSLA: "Consumer Discretionary", HD: "Consumer Discretionary",
  NKE: "Consumer Discretionary", SBUX: "Consumer Discretionary", MCD: "Consumer Discretionary",
  LULU: "Consumer Discretionary", ABNB: "Consumer Discretionary", BKNG: "Consumer Discretionary",
  F: "Consumer Discretionary", GM: "Consumer Discretionary", RIVN: "Consumer Discretionary",
  CMG: "Consumer Discretionary", DKNG: "Consumer Discretionary",
  // Consumer Staples
  WMT: "Consumer Staples", COST: "Consumer Staples", PG: "Consumer Staples", KO: "Consumer Staples",
  PEP: "Consumer Staples", TGT: "Consumer Staples",
  // Financials
  JPM: "Financials", BAC: "Financials", WFC: "Financials", GS: "Financials", MS: "Financials",
  C: "Financials", SCHW: "Financials", V: "Financials", MA: "Financials", PYPL: "Financials",
  COIN: "Financials", HOOD: "Financials", SOFI: "Financials", AXP: "Financials",
  // Health Care / Biotech
  UNH: "Health Care", LLY: "Health Care", JNJ: "Health Care", PFE: "Health Care", MRK: "Health Care",
  ABBV: "Health Care", TMO: "Health Care", ISRG: "Health Care", CVS: "Health Care", HIMS: "Health Care",
  MRNA: "Biotechnology", AMGN: "Biotechnology", GILD: "Biotechnology", VRTX: "Biotechnology", REGN: "Biotechnology",
  // Energy
  XOM: "Energy", CVX: "Energy", OXY: "Energy", COP: "Energy", SLB: "Energy", DVN: "Energy",
  // Industrials
  BA: "Industrials", CAT: "Industrials", DE: "Industrials", GE: "Industrials", UPS: "Industrials",
  LMT: "Industrials", RTX: "Industrials", DAL: "Industrials", UAL: "Industrials", AAL: "Industrials",
  // Materials / Utilities / Real Estate
  FCX: "Materials", NEM: "Materials", DOW: "Materials", NEE: "Utilities", VST: "Utilities",
  CEG: "Utilities", AMT: "Real Estate", PLD: "Real Estate",
};

export const SECTOR_ETF_TICKERS = ["XLK", "SMH", "XLC", "XLY", "XLP", "XLE", "XLF", "XLV", "XBI", "XLI", "XLB", "XLRE", "XLU"];
