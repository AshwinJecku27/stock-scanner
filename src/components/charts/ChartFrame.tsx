"use client";

import type { ReactNode } from "react";

/** Consistent chart chrome: title, subtitle, fixed height, and a hidden data table for screen readers. */
export function ChartFrame({
  title,
  subtitle,
  children,
  height = 240,
  table,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  height?: number;
  table?: { headers: string[]; rows: Array<Array<string | number>> };
}) {
  return (
    <figure className="panel p-4">
      <figcaption className="mb-3">
        <p className="text-sm font-medium">{title}</p>
        {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
      </figcaption>
      <div style={{ height }}>{children}</div>
      {table && (
        <table className="sr-only">
          <thead>
            <tr>{table.headers.map((h) => <th key={h}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {table.rows.map((r, i) => (
              <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
            ))}
          </tbody>
        </table>
      )}
    </figure>
  );
}

export const axisProps = {
  stroke: "var(--muted)",
  tick: { fill: "var(--muted)", fontSize: 11 },
  tickLine: false,
  axisLine: false,
} as const;

export const gridProps = { stroke: "var(--grid)", strokeDasharray: "0", vertical: false } as const;

export function TooltipBox({ title, lines }: { title: string; lines: Array<[string, string]> }) {
  return (
    <div className="rounded-md border border-border bg-panel px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium">{title}</p>
      {lines.map(([k, v]) => (
        <p key={k} className="flex justify-between gap-4 text-muted">
          <span>{k}</span>
          <span className="num text-text">{v}</span>
        </p>
      ))}
    </div>
  );
}
