const STYLES: Record<string, { label: string; color: string; icon: string }> = {
  LOW: { label: "Low risk", color: "var(--gain)", icon: "●" },
  MEDIUM: { label: "Med risk", color: "var(--warn)", icon: "◆" },
  HIGH: { label: "High risk", color: "var(--loss)", icon: "▲" },
};

/** Risk is shown with icon + text, never colour alone. */
export function RiskBadge({ risk }: { risk: string }) {
  const s = STYLES[risk] ?? STYLES.MEDIUM;
  return (
    <span className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[11px] font-medium text-text">
      <span aria-hidden style={{ color: s.color }}>{s.icon}</span>
      {s.label}
    </span>
  );
}
