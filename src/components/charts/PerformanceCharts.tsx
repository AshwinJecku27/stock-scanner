"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DayRow } from "@/lib/performance";
import { axisProps, ChartFrame, gridProps, TooltipBox } from "./ChartFrame";

const pct = (x: number, d = 2) => `${x > 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;
const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Equity curve — single series, crosshair tooltip. */
export function EquityCurveChart({ series }: { series: DayRow[] }) {
  const data = [{ date: "start", equity: 100 }, ...series.map((s) => ({ date: s.date, equity: s.equity }))];
  return (
    <ChartFrame
      title="Equity curve"
      subtitle="$100 compounded daily, equal weight across each day's picks"
      height={280}
      table={{ headers: ["Date", "Equity"], rows: series.map((s) => [s.date, s.equity.toFixed(2)]) }}
    >
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
          <defs>
            <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.25} />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="date" {...axisProps} tickFormatter={(d) => (d === "start" ? "" : shortDate(d))} minTickGap={40} />
          <YAxis {...axisProps} domain={["auto", "auto"]} width={52} tickFormatter={(v) => `$${v.toFixed(0)}`} />
          <ReferenceLine y={100} stroke="var(--muted)" strokeDasharray="3 3" />
          <Tooltip
            cursor={{ stroke: "var(--muted)", strokeWidth: 1 }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <TooltipBox
                  title={payload[0].payload.date === "start" ? "Start" : shortDate(payload[0].payload.date)}
                  lines={[["Equity", `$${(payload[0].value as number).toFixed(2)}`]]}
                />
              ) : null
            }
          />
          <Area type="monotone" dataKey="equity" stroke="var(--accent)" strokeWidth={2} fill="url(#eqFill)" activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--panel)" }} />
        </AreaChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** Daily portfolio returns — diverging bars (sign is also encoded by direction from zero). */
export function DailyReturnsChart({ series }: { series: DayRow[] }) {
  const data = series.map((s) => ({ date: s.date, r: s.portfolioReturn, wins: s.wins, picks: s.picks }));
  return (
    <ChartFrame
      title="Daily returns"
      subtitle="Average of that day's 5 picks"
      table={{ headers: ["Date", "Return"], rows: data.map((d) => [d.date, pct(d.r)]) }}
    >
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }} barCategoryGap={2}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="date" {...axisProps} tickFormatter={shortDate} minTickGap={40} />
          <YAxis {...axisProps} width={52} tickFormatter={(v) => pct(v, 1)} />
          <ReferenceLine y={0} stroke="var(--muted)" />
          <Tooltip
            cursor={{ fill: "var(--panel-2)" }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <TooltipBox
                  title={shortDate(payload[0].payload.date)}
                  lines={[
                    ["Return", pct(payload[0].payload.r)],
                    ["Winners", `${payload[0].payload.wins}/${payload[0].payload.picks}`],
                  ]}
                />
              ) : null
            }
          />
          <Bar dataKey="r" radius={[3, 3, 3, 3]} maxBarSize={14}>
            {data.map((d) => (
              <Cell key={d.date} fill={d.r >= 0 ? "var(--gain)" : "var(--loss)"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** Rolling 20-day pick-level win rate, with a 50% reference. */
export function WinRateChart({ series }: { series: DayRow[] }) {
  const data = series.filter((s) => s.rollingWinRate !== null).map((s) => ({ date: s.date, w: s.rollingWinRate! }));
  return (
    <ChartFrame
      title="Win rate"
      subtitle="Rolling 20 trading days (≈100 picks)"
      table={{ headers: ["Date", "Win rate"], rows: data.map((d) => [d.date, pct(d.w, 1)]) }}
    >
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="date" {...axisProps} tickFormatter={shortDate} minTickGap={40} />
          <YAxis {...axisProps} width={44} domain={[0, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} />
          <ReferenceLine y={0.5} stroke="var(--muted)" strokeDasharray="3 3" label={{ value: "50%", fill: "var(--muted)", fontSize: 10, position: "insideTopRight" }} />
          <Tooltip
            cursor={{ stroke: "var(--muted)", strokeWidth: 1 }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <TooltipBox title={shortDate(payload[0].payload.date)} lines={[["Win rate", `${((payload[0].value as number) * 100).toFixed(1)}%`]]} />
              ) : null
            }
          />
          <Line type="monotone" dataKey="w" stroke="var(--accent)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--panel)" }} />
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** Sector allocation — horizontal bars by pick count (one hue; length carries magnitude). */
export function SectorChart({ sectors }: { sectors: Array<{ sector: string; count: number; avgReturn: number }> }) {
  const data = sectors.slice(0, 10);
  return (
    <ChartFrame
      title="Sector allocation"
      subtitle="Number of picks per sector · hover for average return"
      height={Math.max(160, data.length * 30)}
      table={{ headers: ["Sector", "Picks", "Avg return"], rows: data.map((d) => [d.sector, d.count, pct(d.avgReturn)]) }}
    >
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 28, bottom: 0, left: 8 }} barCategoryGap={4}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="sector" {...axisProps} width={150} />
          <Tooltip
            cursor={{ fill: "var(--panel-2)" }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <TooltipBox
                  title={payload[0].payload.sector}
                  lines={[
                    ["Picks", String(payload[0].payload.count)],
                    ["Avg return", pct(payload[0].payload.avgReturn)],
                  ]}
                />
              ) : null
            }
          />
          <Bar dataKey="count" fill="var(--accent)" radius={[0, 4, 4, 0]} maxBarSize={18} label={{ position: "right", fill: "var(--muted)", fontSize: 11 }} />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** Factor score breakdown for a single pick. */
export function FactorBarChart({ data }: { data: Array<{ factor: string; score: number; weight: number }> }) {
  return (
    <ChartFrame
      title="Factor scores"
      subtitle="0–100 per factor; 50 = neutral. Bar label shows weight in the composite."
      height={220}
      table={{ headers: ["Factor", "Score", "Weight"], rows: data.map((d) => [d.factor, d.score.toFixed(0), pct(d.weight, 0)]) }}
    >
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 40, bottom: 0, left: 8 }} barCategoryGap={6}>
          <XAxis type="number" domain={[0, 100]} {...axisProps} />
          <YAxis type="category" dataKey="factor" {...axisProps} width={140} />
          <ReferenceLine x={50} stroke="var(--muted)" strokeDasharray="3 3" />
          <Tooltip
            cursor={{ fill: "var(--panel-2)" }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <TooltipBox
                  title={payload[0].payload.factor}
                  lines={[
                    ["Score", (payload[0].payload.score as number).toFixed(1)],
                    ["Weight", `${(payload[0].payload.weight * 100).toFixed(0)}%`],
                    ["Contribution", (payload[0].payload.score * payload[0].payload.weight).toFixed(1)],
                  ]}
                />
              ) : null
            }
          />
          <Bar dataKey="score" fill="var(--accent)" radius={[0, 4, 4, 0]} maxBarSize={18} label={{ position: "right", fill: "var(--muted)", fontSize: 11, formatter: (v: unknown) => Number(v).toFixed(0) }} />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
