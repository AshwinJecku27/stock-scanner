/**
 * Typed access to environment variables. API keys are read ONLY from the
 * environment — never stored in the database or exposed to the client.
 */
const get = (k: string) => {
  const v = process.env[k];
  return v && v.trim() !== "" ? v.trim() : undefined;
};

export const env = {
  polygonKey: () => get("POLYGON_API_KEY"),
  finnhubKey: () => get("FINNHUB_API_KEY"),
  alpacaKeyId: () => get("ALPACA_API_KEY_ID"),
  alpacaSecret: () => get("ALPACA_API_SECRET_KEY"),
  alpacaFeed: () => get("ALPACA_DATA_FEED") ?? "iex",
  alphaVantageKey: () => get("ALPHA_VANTAGE_API_KEY"),
  newsApiKey: () => get("NEWSAPI_KEY"),
  yahooEnabled: () => get("YAHOO_FALLBACK_ENABLED") !== "false",
  anthropicKey: () => get("ANTHROPIC_API_KEY"),
  anthropicModel: () => get("ANTHROPIC_MODEL") ?? "claude-sonnet-5-5",
  resendKey: () => get("RESEND_API_KEY"),
  alertFrom: () => get("ALERT_EMAIL_FROM") ?? "Daily 5 Stocks <onboarding@resend.dev>",
  telegramToken: () => get("TELEGRAM_BOT_TOKEN"),
  telegramChatId: () => get("TELEGRAM_CHAT_ID"),
  vapidPublic: () => get("NEXT_PUBLIC_VAPID_PUBLIC_KEY"),
  vapidPrivate: () => get("VAPID_PRIVATE_KEY"),
  vapidSubject: () => get("VAPID_SUBJECT") ?? "mailto:admin@example.com",
  cronSecret: () => get("CRON_SECRET"),
  adminPassword: () => get("ADMIN_PASSWORD"),
  appUrl: () => get("NEXT_PUBLIC_APP_URL") ?? "http://localhost:3000",
  maxCandidates: () => Number(get("SCREENER_MAX_CANDIDATES") ?? 60),
};

/** Which integrations are configured — shown on the Settings page (never the values). */
export function integrationStatus() {
  return [
    { name: "Polygon.io", role: "Primary: snapshots, pre-market, bars, options", ok: !!env.polygonKey() },
    { name: "Alpaca", role: "Fallback bars/movers + exchange calendar", ok: !!(env.alpacaKeyId() && env.alpacaSecret()) },
    { name: "Finnhub", role: "Earnings, analyst actions, news, sectors", ok: !!env.finnhubKey() },
    { name: "Alpha Vantage", role: "News-sentiment fallback", ok: !!env.alphaVantageKey() },
    { name: "NewsAPI", role: "Headline fallback", ok: !!env.newsApiKey() },
    { name: "Yahoo Finance", role: "Keyless bar fallback (unofficial)", ok: env.yahooEnabled() },
    { name: "Anthropic (Claude)", role: "AI write-ups (optional)", ok: !!env.anthropicKey() },
    { name: "Resend (email)", role: "Email alerts", ok: !!env.resendKey() },
    { name: "Telegram", role: "Telegram alerts", ok: !!(env.telegramToken() && env.telegramChatId()) },
    { name: "Web Push (VAPID)", role: "Browser push alerts", ok: !!(env.vapidPublic() && env.vapidPrivate()) },
    { name: "Cron secret", role: "Protects scheduled jobs", ok: !!env.cronSecret() },
  ];
}
