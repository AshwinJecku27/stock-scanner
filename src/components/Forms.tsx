"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  addWatchlistAction,
  runCloseAction,
  runGenerateAction,
  saveWeightsAction,
  savePreferencesAction,
  subscribeEmailAction,
  type ActionState,
} from "@/app/actions";
import type { Preferences } from "@/lib/settings";
import { FACTOR_KEYS, FACTOR_LABELS, type Weights } from "@/lib/types";

function Submit({ children, variant = "primary" }: { children: React.ReactNode; variant?: "primary" | "plain" }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={`btn ${variant === "primary" ? "btn-primary" : ""} disabled:opacity-60`}>
      {pending ? "Working…" : children}
    </button>
  );
}

function Result({ state }: { state: ActionState }) {
  if (!state) return null;
  return (
    <p role="status" className="text-sm" style={{ color: state.ok ? "var(--muted)" : "var(--loss)" }}>
      {state.ok ? "✓ " : "✕ "}
      {state.message}
    </p>
  );
}

export function WeightsForm({ initial }: { initial: Weights }) {
  const [state, action] = useActionState(saveWeightsAction, null);
  const [w, setW] = useState(() => Object.fromEntries(FACTOR_KEYS.map((k) => [k, Math.round(initial[k] * 1000) / 10])));
  const total = useMemo(() => FACTOR_KEYS.reduce((s, k) => s + Number(w[k] || 0), 0), [w]);
  return (
    <form action={action} className="space-y-3">
      {FACTOR_KEYS.map((k) => (
        <label key={k} className="grid grid-cols-[1fr_auto_64px] items-center gap-3 text-sm">
          <span>{FACTOR_LABELS[k]}</span>
          <input
            type="range"
            min={0}
            max={60}
            step={0.5}
            value={w[k]}
            onChange={(e) => setW({ ...w, [k]: Number(e.target.value) })}
            className="w-40 accent-[var(--accent)]"
            aria-label={`${FACTOR_LABELS[k]} weight`}
          />
          <input
            name={k}
            type="number"
            min={0}
            max={100}
            step={0.5}
            value={w[k]}
            onChange={(e) => setW({ ...w, [k]: Number(e.target.value) })}
            className="num w-16 text-right"
          />
        </label>
      ))}
      <div className="flex items-center justify-between border-t border-border pt-3 text-sm">
        <span className="text-muted">
          Total <span className="num text-text">{total.toFixed(1)}%</span>
          {Math.abs(total - 100) > 0.05 && " — will be normalised to 100%"}
        </span>
        <Submit>Save weights</Submit>
      </div>
      <Result state={state} />
    </form>
  );
}

export function PreferencesForm({ prefs }: { prefs: Preferences }) {
  const [state, action] = useActionState(savePreferencesAction, null);
  const field = "flex flex-col gap-1 text-sm";
  return (
    <form action={action} className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <label className={field}>
          <span className="label">Min price ($)</span>
          <input name="minPrice" type="number" step="0.5" defaultValue={prefs.minPrice} className="num" />
        </label>
        <label className={field}>
          <span className="label">Min $ volume (M)</span>
          <input name="minDollarVolumeM" type="number" step="1" defaultValue={prefs.minDollarVolume / 1e6} className="num" />
        </label>
        <label className={field}>
          <span className="label">Max picks / sector</span>
          <input name="maxPerSector" type="number" min={1} max={5} defaultValue={prefs.maxPerSector} className="num" />
        </label>
        <label className={field}>
          <span className="label">Min gap (%)</span>
          <input name="minGapPct" type="number" step="0.5" defaultValue={prefs.minGapPct * 100} className="num" />
        </label>
      </div>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="label mb-2">Features</legend>
        {(
          [
            ["emailAlerts", "Email alerts", prefs.emailAlerts],
            ["telegramAlerts", "Telegram alerts", prefs.telegramAlerts],
            ["pushAlerts", "Push notifications", prefs.pushAlerts],
            ["useAiAnalysis", "AI write-ups (Claude)", prefs.useAiAnalysis],
            ["paperTradeAuto", "Auto paper-trade every pick", prefs.paperTradeAuto],
          ] as const
        ).map(([name, label, checked]) => (
          <label key={name} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name={name} defaultChecked={checked} className="accent-[var(--accent)]" />
            {label}
          </label>
        ))}
        <label className="flex items-center gap-2 text-sm">
          Paper size per pick $
          <input name="paperTradeSize" type="number" step="100" defaultValue={prefs.paperTradeSize} className="num w-28" />
        </label>
      </fieldset>
      <div className="flex items-center gap-3">
        <Submit>Save preferences</Submit>
        <Result state={state} />
      </div>
    </form>
  );
}

export function RunJobsForm() {
  const [genState, genAction] = useActionState(runGenerateAction, null);
  const [closeState, closeAction] = useActionState(runCloseAction, null);
  return (
    <div className="space-y-4">
      <form action={genAction} className="flex flex-wrap items-center gap-3">
        <Submit>Run screener now</Submit>
        <label className="flex items-center gap-1.5 text-sm text-muted">
          <input type="checkbox" name="force" className="accent-[var(--accent)]" /> Replace today&apos;s picks
        </label>
        <label className="flex items-center gap-1.5 text-sm text-muted">
          <input type="checkbox" name="notify" className="accent-[var(--accent)]" /> Send alerts
        </label>
      </form>
      <Result state={genState} />
      <form action={closeAction} className="flex items-center gap-3">
        <Submit variant="plain">Run close job now</Submit>
        <span className="text-xs text-muted">Records exits for today&apos;s open picks (after 16:00 ET).</span>
      </form>
      <Result state={closeState} />
    </div>
  );
}

export function EmailSubscribeForm() {
  const [state, action] = useActionState(subscribeEmailAction, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input name="email" type="email" required placeholder="you@example.com" className="min-w-56 flex-1" />
      <Submit>Subscribe</Submit>
      <Result state={state} />
    </form>
  );
}

export function WatchlistAddForm() {
  const [state, action] = useActionState(addWatchlistAction, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input name="ticker" required placeholder="Ticker (e.g. NVDA)" className="num w-40 uppercase" maxLength={10} />
      <input name="note" placeholder="Note (optional)" className="min-w-48 flex-1" maxLength={200} />
      <Submit>Add</Submit>
      <Result state={state} />
    </form>
  );
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** Registers the service worker and stores the push subscription. */
export function PushSubscribeButton({ vapidPublicKey }: { vapidPublicKey?: string }) {
  const [status, setStatus] = useState<string>("");
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported("serviceWorker" in navigator && "PushManager" in window), []);

  if (!vapidPublicKey) return <p className="text-sm text-muted">Set VAPID keys to enable browser push.</p>;
  if (!supported) return <p className="text-sm text-muted">This browser doesn&apos;t support push notifications.</p>;

  async function subscribe() {
    try {
      setStatus("Requesting permission…");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setStatus("Permission denied.");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey!),
      });
      const res = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "push", subscription: sub.toJSON() }),
      });
      setStatus(res.ok ? "✓ This browser will receive pick alerts." : "Subscription failed.");
    } catch (err) {
      setStatus(`Failed: ${(err as Error).message}`);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={subscribe} className="btn">
        Enable push on this device
      </button>
      {status && <span className="text-sm text-muted">{status}</span>}
    </div>
  );
}
