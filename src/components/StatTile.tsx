import { signTone } from "@/lib/format";

export function StatTile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: number | null }) {
  return (
    <div className="panel p-4">
      <p className="label">{label}</p>
      <p className="num mt-1 flex items-baseline gap-1.5 text-2xl font-semibold">
        {tone !== undefined && tone !== null && tone !== 0 && (
          <span aria-hidden className="text-xs" style={{ color: signTone(tone) }}>
            {tone > 0 ? "▲" : "▼"}
          </span>
        )}
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
