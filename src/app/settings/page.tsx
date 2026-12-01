import type { Metadata } from "next";
import { resetWeightsAction, unsubscribeAction } from "@/app/actions";
import { EmailSubscribeForm, PreferencesForm, PushSubscribeButton, RunJobsForm, WeightsForm } from "@/components/Forms";
import { env, integrationStatus } from "@/lib/env";
import { fmtNum, fmtPct } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { getActiveWeights, getCalibration, getPreferences } from "@/lib/settings";
import { fromDbDate } from "@/lib/time";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";
// Manual screener runs execute inside this route's server actions.
export const maxDuration = 300;

export default async function SettingsPage() {
  const [prefs, weights, calibration, weightHistory, runs, subscribers] = await Promise.all([
    getPreferences(),
    getActiveWeights(),
    getCalibration(),
    prisma.factorWeights.findMany({ orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.pickRun.findMany({ orderBy: { startedAt: "desc" }, take: 8 }),
    prisma.subscriber.findMany({ where: { active: true, channel: "email" }, orderBy: { createdAt: "desc" } }),
  ]);
  const integrations = integrationStatus();

  return (
    <div className="space-y-6">
      <div>
        <p className="label">Admin</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Settings</h1>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section
          title="API keys & integrations"
          subtitle="Keys are read from environment variables only — never stored in the database or sent to the browser. Edit them in .env.local or Vercel → Settings → Environment Variables, then redeploy."
        >
          <ul className="divide-y divide-border text-sm">
            {integrations.map((i) => (
              <li key={i.name} className="flex items-center justify-between gap-3 py-2">
                <div>
                  <p>{i.name}</p>
                  <p className="text-xs text-muted">{i.role}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs">
                  <span aria-hidden style={{ color: i.ok ? "var(--gain)" : "var(--muted)" }}>{i.ok ? "●" : "○"}</span>
                  {i.ok ? "Configured" : "Not set"}
                </span>
              </li>
            ))}
          </ul>
        </Section>

        <Section
          title="Factor weights"
          subtitle={`Active: ${weights.source}. The backtest optimiser (npm run backtest -- --apply) can replace these with out-of-sample-validated weights.`}
        >
          <WeightsForm initial={weights.weights} />
          <form action={resetWeightsAction} className="mt-3">
            <button className="text-xs text-muted underline hover:text-text">Reset to spec weights (30/25/20/15/10)</button>
          </form>
          <div className="mt-4 border-t border-border pt-3 text-xs text-muted">
            <p className="mb-1">
              Expected-return calibration: <span className="num text-text">{fmtNum(calibration.intercept, 4)} + {fmtNum(calibration.slope, 3)} × edge × ATR%</span>
            </p>
            <p className="label mb-1 mt-2">Weight history</p>
            <ul className="space-y-1">
              {weightHistory.map((w) => (
                <li key={w.id} className="num flex flex-wrap justify-between gap-2">
                  <span>
                    {w.createdAt.toISOString().slice(0, 10)} · {w.source}
                    {w.active ? " · active" : ""}
                  </span>
                  <span>
                    {[w.technical, w.volume, w.news, w.options, w.market].map((x) => (x * 100).toFixed(0)).join("/")}
                    {w.testSharpe !== null && ` · test Sharpe ${w.testSharpe.toFixed(2)}`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Section>
      </div>

      <Section title="Screener & feature preferences">
        <PreferencesForm prefs={prefs} />
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Alerts" subtitle="Email via Resend, Telegram via your bot/chat id, and browser push via VAPID.">
          <div className="space-y-4">
            <EmailSubscribeForm />
            {subscribers.length > 0 && (
              <ul className="space-y-1 text-sm">
                {subscribers.map((s) => (
                  <li key={s.id} className="flex items-center justify-between">
                    <span className="text-muted">{s.email}</span>
                    <form action={unsubscribeAction}>
                      <input type="hidden" name="id" value={s.id} />
                      <button className="text-xs text-muted underline hover:text-text">Remove</button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
            <PushSubscribeButton vapidPublicKey={env.vapidPublic()} />
          </div>
        </Section>

        <Section title="Jobs" subtitle="Scheduled: screener at 8:30 AM ET, close job at ~4:10 PM ET, every trading day.">
          <RunJobsForm />
        </Section>
      </div>

      <Section title="Recent runs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="label text-left">
                {["Date", "Job", "Started (UTC)", "Universe", "Scored", "Sources", "Status"].map((h) => (
                  <th key={h} className="py-1.5 pr-4 font-normal">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-t border-border align-top">
                  <td className="num py-2 pr-4">{fromDbDate(r.date)}</td>
                  <td className="py-2 pr-4">{r.kind}</td>
                  <td className="num py-2 pr-4 text-muted">{r.startedAt.toISOString().slice(11, 19)}</td>
                  <td className="num py-2 pr-4">{r.universeSize || "—"}</td>
                  <td className="num py-2 pr-4">{r.candidatesScored}</td>
                  <td className="py-2 pr-4 text-xs text-muted">{r.providersUsed.join(", ") || "—"}</td>
                  <td className="py-2 text-xs">
                    {r.error ? (
                      <span style={{ color: "var(--loss)" }}>✕ {r.error}</span>
                    ) : r.finishedAt ? (
                      <details>
                        <summary className="cursor-pointer text-muted">✓ ok · {r.warnings.length} warnings</summary>
                        <ul className="mt-1 max-w-md space-y-0.5 text-muted">
                          {r.warnings.map((w, i) => <li key={i}>{w}</li>)}
                        </ul>
                      </details>
                    ) : (
                      "running…"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!runs.length && <p className="py-4 text-sm text-muted">No runs yet.</p>}
        </div>
        <p className="mt-3 text-xs text-muted">Min. liquidity: {fmtPct(prefs.minGapPct, 1)} gap floor · ${prefs.minPrice} price · ${(prefs.minDollarVolume / 1e6).toFixed(0)}M daily volume · OTC excluded.</p>
      </Section>
    </div>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="panel p-5">
      <h2 className="font-medium">{title}</h2>
      {subtitle && <p className="mt-1 text-xs leading-relaxed text-muted">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}
