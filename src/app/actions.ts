"use server";

/**
 * Server Actions for every mutation in the UI. Each one re-checks admin auth
 * (middleware already guards the pages that render these forms).
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { closePicks, generatePicks } from "@/lib/pipeline";
import { prisma } from "@/lib/prisma";
import { savePreferences, setActiveWeights } from "@/lib/settings";
import { DEFAULT_WEIGHTS, FACTOR_KEYS, type Weights } from "@/lib/types";

export type ActionState = { ok: boolean; message: string } | null;

const num = (v: FormDataEntryValue | null) => (v === null || v === "" ? undefined : Number(v));
const bool = (v: FormDataEntryValue | null) => v === "on" || v === "true";

export async function saveWeightsAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const w = Object.fromEntries(FACTOR_KEYS.map((k) => [k, Number(form.get(k) ?? 0) / 100])) as Weights;
  const total = FACTOR_KEYS.reduce((s, k) => s + w[k], 0);
  if (!(total > 0) || FACTOR_KEYS.some((k) => w[k] < 0 || !Number.isFinite(w[k]))) {
    return { ok: false, message: "Weights must be non-negative numbers." };
  }
  await setActiveWeights(w, "manual", { notes: "Set from Settings" });
  revalidatePath("/settings");
  return { ok: true, message: `Saved (normalised from ${(total * 100).toFixed(0)}% to 100%).` };
}

export async function resetWeightsAction(): Promise<void> {
  await requireAdmin();
  await setActiveWeights(DEFAULT_WEIGHTS, "default", { notes: "Reset to spec weights" });
  revalidatePath("/settings");
}

export async function savePreferencesAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  try {
    await savePreferences({
      minPrice: num(form.get("minPrice")),
      minDollarVolume: num(form.get("minDollarVolumeM")) !== undefined ? num(form.get("minDollarVolumeM"))! * 1e6 : undefined,
      maxPerSector: num(form.get("maxPerSector")),
      minGapPct: num(form.get("minGapPct")) !== undefined ? num(form.get("minGapPct"))! / 100 : undefined,
      emailAlerts: bool(form.get("emailAlerts")),
      telegramAlerts: bool(form.get("telegramAlerts")),
      pushAlerts: bool(form.get("pushAlerts")),
      useAiAnalysis: bool(form.get("useAiAnalysis")),
      paperTradeAuto: bool(form.get("paperTradeAuto")),
      paperTradeSize: num(form.get("paperTradeSize")),
    });
    revalidatePath("/settings");
    return { ok: true, message: "Preferences saved." };
  } catch (err) {
    return { ok: false, message: err instanceof z.ZodError ? err.issues.map((i) => `${i.path}: ${i.message}`).join("; ") : (err as Error).message };
  }
}

export async function runGenerateAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const r = await generatePicks({ force: bool(form.get("force")), notify: bool(form.get("notify")) });
  revalidatePath("/");
  revalidatePath("/settings");
  return {
    ok: r.status === "created" || r.status === "exists",
    message: r.status === "created" ? `Published: ${r.tickers?.join(", ")}` : `${r.status}: ${r.message ?? ""}`,
  };
}

export async function runCloseAction(): Promise<ActionState> {
  await requireAdmin();
  const r = await closePicks();
  revalidatePath("/");
  revalidatePath("/performance");
  return { ok: true, message: `Close job: ${r.status}, ${r.closed} closed.` };
}

const TickerSchema = z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9.\-]{0,9}$/, "Invalid ticker");

export async function addWatchlistAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = TickerSchema.safeParse(form.get("ticker"));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const note = String(form.get("note") ?? "").slice(0, 200) || null;
  await prisma.watchlistItem.upsert({ where: { ticker: parsed.data }, create: { ticker: parsed.data, note }, update: { note } });
  revalidatePath("/watchlist");
  return { ok: true, message: `${parsed.data} added.` };
}

export async function removeWatchlistAction(form: FormData): Promise<void> {
  await requireAdmin();
  await prisma.watchlistItem.deleteMany({ where: { ticker: String(form.get("ticker")) } });
  revalidatePath("/watchlist");
}

export async function paperTradeAction(form: FormData): Promise<void> {
  await requireAdmin();
  const pickId = String(form.get("pickId"));
  const dollars = Math.max(100, Number(form.get("dollars") ?? 10_000));
  const pick = await prisma.dailyPick.findUnique({ where: { id: pickId } });
  if (!pick || pick.status !== "OPEN") return;
  await prisma.paperTrade.upsert({
    where: { pickId },
    create: { pickId, ticker: pick.ticker, date: pick.date, shares: Math.floor(dollars / pick.entryPrice) },
    update: { shares: Math.floor(dollars / pick.entryPrice) },
  });
  revalidatePath("/paper");
}

export async function cancelPaperTradeAction(form: FormData): Promise<void> {
  await requireAdmin();
  await prisma.paperTrade.deleteMany({ where: { id: String(form.get("id")), status: "OPEN" } });
  revalidatePath("/paper");
}

export async function subscribeEmailAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const email = z.string().email().safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  if (!email.success) return { ok: false, message: "Enter a valid email." };
  await prisma.subscriber.upsert({
    where: { email: email.data },
    create: { channel: "email", email: email.data },
    update: { active: true },
  });
  revalidatePath("/settings");
  return { ok: true, message: `${email.data} subscribed.` };
}

export async function unsubscribeAction(form: FormData): Promise<void> {
  await requireAdmin();
  await prisma.subscriber.update({ where: { id: String(form.get("id")) }, data: { active: false } });
  revalidatePath("/settings");
}
