"use client";

import { useEffect, useState } from "react";
import { etParts, isTradingDayStatic, MARKET_CLOSE_MIN, MARKET_OPEN_MIN, PREMARKET_OPEN_MIN } from "@/lib/time";

function status(now: number) {
  const p = etParts(now);
  if (!isTradingDayStatic(p.date)) return { label: "Closed", tone: "var(--muted)" };
  if (p.minutes >= MARKET_OPEN_MIN && p.minutes < MARKET_CLOSE_MIN) return { label: "Market open", tone: "var(--gain)" };
  if (p.minutes >= PREMARKET_OPEN_MIN && p.minutes < MARKET_OPEN_MIN) return { label: "Pre-market", tone: "var(--warn)" };
  if (p.minutes >= MARKET_CLOSE_MIN && p.minutes < 20 * 60) return { label: "After hours", tone: "var(--warn)" };
  return { label: "Closed", tone: "var(--muted)" };
}

export function MarketClock() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  if (now === null) return null;
  const s = status(now);
  const time = new Date(now).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });
  return (
    <span className="hidden items-center gap-2 text-xs text-muted md:inline-flex">
      <span className="h-2 w-2 rounded-full" style={{ background: s.tone }} aria-hidden />
      {s.label} · <span className="num">{time} ET</span>
    </span>
  );
}
