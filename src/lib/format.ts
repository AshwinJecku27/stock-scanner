export const fmtPrice = (x: number | null | undefined) =>
  x === null || x === undefined ? "—" : x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtPct = (x: number | null | undefined, digits = 2, signed = true) =>
  x === null || x === undefined || !Number.isFinite(x)
    ? "—"
    : `${signed && x > 0 ? "+" : ""}${(x * 100).toFixed(digits)}%`;

export const fmtNum = (x: number | null | undefined, digits = 2) =>
  x === null || x === undefined || !Number.isFinite(x) ? "—" : x.toFixed(digits);

export const fmtCompact = (x: number | null | undefined) =>
  x === null || x === undefined ? "—" : Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(x);

export const signTone = (x: number | null | undefined) =>
  x === null || x === undefined || x === 0 ? "var(--muted)" : x > 0 ? "var(--gain)" : "var(--loss)";
