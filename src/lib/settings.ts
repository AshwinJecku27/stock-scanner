/**
 * App preferences (non-secret) and model parameters stored in Postgres.
 */
import { z } from "zod";
import { prisma } from "./prisma";
import { normalizeWeights } from "./scoring";
import { DEFAULT_CALIBRATION, DEFAULT_WEIGHTS, type Calibration, type Weights } from "./types";

export const PreferencesSchema = z.object({
  minPrice: z.number().min(1).max(1000).default(5),
  minDollarVolume: z.number().min(1e6).max(1e10).default(20_000_000),
  maxPerSector: z.number().int().min(1).max(5).default(2),
  minGapPct: z.number().min(-0.2).max(0.2).default(-0.01),
  emailAlerts: z.boolean().default(true),
  telegramAlerts: z.boolean().default(true),
  pushAlerts: z.boolean().default(true),
  useAiAnalysis: z.boolean().default(true),
  paperTradeAuto: z.boolean().default(false),
  paperTradeSize: z.number().min(100).max(1_000_000).default(10_000),
});
export type Preferences = z.infer<typeof PreferencesSchema>;
export const DEFAULT_PREFERENCES: Preferences = PreferencesSchema.parse({});

export async function getPreferences(): Promise<Preferences> {
  const row = await prisma.setting.findUnique({ where: { key: "preferences" } });
  const parsed = PreferencesSchema.safeParse({ ...DEFAULT_PREFERENCES, ...((row?.value as object) ?? {}) });
  return parsed.success ? parsed.data : DEFAULT_PREFERENCES;
}

export async function savePreferences(p: Partial<Preferences>) {
  const merged = PreferencesSchema.parse({ ...(await getPreferences()), ...p });
  await prisma.setting.upsert({
    where: { key: "preferences" },
    create: { key: "preferences", value: merged },
    update: { value: merged },
  });
  return merged;
}

export async function getActiveWeights(): Promise<{ weights: Weights; source: string }> {
  const row = await prisma.factorWeights.findFirst({ where: { active: true }, orderBy: { createdAt: "desc" } });
  if (!row) return { weights: DEFAULT_WEIGHTS, source: "default" };
  return {
    weights: normalizeWeights({
      technical: row.technical,
      volume: row.volume,
      news: row.news,
      options: row.options,
      market: row.market,
    }),
    source: row.source,
  };
}

export async function setActiveWeights(
  w: Weights,
  source: "default" | "manual" | "optimizer",
  diagnostics: { trainSharpe?: number; testSharpe?: number; testWinRate?: number; notes?: string } = {},
) {
  const n = normalizeWeights(w);
  return prisma.$transaction([
    prisma.factorWeights.updateMany({ where: { active: true }, data: { active: false } }),
    prisma.factorWeights.create({ data: { ...n, source, active: true, ...diagnostics } }),
  ]);
}

export async function getCalibration(): Promise<Calibration> {
  const row = await prisma.setting.findUnique({ where: { key: "calibration" } });
  const v = row?.value as Partial<Calibration> | undefined;
  return v && typeof v.slope === "number" && typeof v.intercept === "number"
    ? { slope: v.slope, intercept: v.intercept }
    : DEFAULT_CALIBRATION;
}

export async function saveCalibration(c: Calibration) {
  await prisma.setting.upsert({
    where: { key: "calibration" },
    create: { key: "calibration", value: c },
    update: { value: c },
  });
}
