/**
 * US-equities calendar and America/New_York time helpers.
 * Server clocks run in UTC; every market decision is made in ET.
 */

const ET_FORMAT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  weekday: "short",
  hour12: false,
});

export interface EtParts {
  date: string; // YYYY-MM-DD
  minutes: number; // minutes since ET midnight
  weekday: number; // 0 = Sun … 6 = Sat
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function etParts(at: Date | number = Date.now()): EtParts {
  const parts = Object.fromEntries(
    ET_FORMAT.formatToParts(new Date(at)).map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const hour = Number(parts.hour) % 24; // "24" can appear at midnight
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: hour * 60 + Number(parts.minute),
    weekday: WEEKDAYS[parts.weekday],
  };
}

export const PREMARKET_OPEN_MIN = 4 * 60; // 04:00 ET
export const SCREEN_TIME_MIN = 8 * 60 + 30; // 08:30 ET
export const MARKET_OPEN_MIN = 9 * 60 + 30; // 09:30 ET
export const EXIT_TIME_MIN = 15 * 60 + 55; // 15:55 ET — "sell before the close"
export const MARKET_CLOSE_MIN = 16 * 60; // 16:00 ET

/**
 * NYSE full-day holidays. Kept as a static fallback; when Alpaca keys are present
 * the live exchange calendar (/v2/calendar) is used instead (see providers/alpaca.ts).
 */
export const NYSE_HOLIDAYS = new Set<string>([
  // 2025
  "2025-01-01", "2025-01-09", "2025-01-20", "2025-02-17", "2025-04-18", "2025-05-26",
  "2025-06-19", "2025-07-04", "2025-09-01", "2025-11-27", "2025-12-25",
  // 2026
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19",
  "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  // 2027
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18",
  "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
]);

/** Early-close (13:00 ET) sessions. */
export const NYSE_EARLY_CLOSES = new Set<string>([
  "2025-07-03", "2025-11-28", "2025-12-24",
  "2026-11-27", "2026-12-24",
  "2027-11-26",
]);

export function isWeekend(date: string): boolean {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
}

export function isTradingDayStatic(date: string): boolean {
  return !isWeekend(date) && !NYSE_HOLIDAYS.has(date);
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function previousTradingDay(date: string): string {
  let d = addDays(date, -1);
  while (!isTradingDayStatic(d)) d = addDays(d, -1);
  return d;
}

/** Most recent trading day on or before `date`. */
export function latestTradingDay(date: string): string {
  let d = date;
  while (!isTradingDayStatic(d)) d = addDays(d, -1);
  return d;
}

/** Converts a YYYY-MM-DD string into the Date Prisma expects for @db.Date columns. */
export function toDbDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

export function fromDbDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function formatLongDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
