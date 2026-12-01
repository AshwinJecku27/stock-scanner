/**
 * Minimal finance-tuned lexicon sentiment scorer for raw headlines
 * (used when no provider-side sentiment model is available).
 * Returns −1 … +1.
 */
// Stems are prefix-matched at word starts, so "upgrade" also matches "upgraded".
const POSITIVE = [
  "beat", "tops", "surge", "soar", "jump", "rall", "upgrade", "raise", "record", "strong",
  "growth", "outperform", "bullish", "approv", "win", "contract", "partnership", "expand",
  "accelerat", "profit", "breakthrough", "exceed", "higher", "gain", "buyback",
];
const NEGATIVE = [
  "miss", "plunge", "sink", "fall", "drop", "slump", "downgrade", "cut", "lower", "weak",
  "loss", "lawsuit", "probe", "investigat", "recall", "bearish", "underperform", "fraud",
  "delay", "layoff", "warn", "decline", "halt", "bankrupt", "dilut", "offering",
];

export function lexiconSentiment(texts: string[]): number {
  let pos = 0;
  let neg = 0;
  for (const raw of texts) {
    const words = raw.toLowerCase().split(/[^a-z]+/).filter(Boolean);
    for (const word of words) {
      if (POSITIVE.some((stem) => word.startsWith(stem))) pos++;
      else if (NEGATIVE.some((stem) => word.startsWith(stem))) neg++;
    }
  }
  const total = pos + neg;
  if (total === 0) return 0;
  // Shrink toward 0 when there's little evidence.
  return ((pos - neg) / total) * Math.min(1, total / 6);
}
