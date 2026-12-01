/**
 * Alert fan-out: email (Resend), Telegram, and Web Push.
 * Every channel is optional and failures never block publishing.
 */
import webpush from "web-push";
import { env } from "./env";
import { fetchJson } from "./http";
import { prisma } from "./prisma";
import type { Preferences } from "./settings";

export interface AlertPick {
  rank: number;
  ticker: string;
  companyName: string;
  entryPrice: number;
  targetPrice: number;
  stopLoss: number;
  confidenceScore: number;
  riskRating: string;
  predictedReturn: number;
  reason: string;
}

const DISCLAIMER = "Educational only — not financial advice. Intraday trading carries substantial risk of loss.";

const fmtPct = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`;

function textSummary(date: string, picks: AlertPick[]) {
  return [
    `Daily 5 Stocks — ${date}`,
    "",
    ...picks.map(
      (p) =>
        `${p.rank}. ${p.ticker} (${p.companyName}) — entry ${p.entryPrice.toFixed(2)} · target ${p.targetPrice.toFixed(2)} · stop ${p.stopLoss.toFixed(2)} · conf ${p.confidenceScore.toFixed(0)}% · ${p.riskRating} risk · exp ${fmtPct(p.predictedReturn)}\n   ${p.reason}`,
    ),
    "",
    DISCLAIMER,
  ].join("\n");
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function htmlSummary(date: string, picks: AlertPick[]) {
  const rows = picks
    .map(
      (p) => `<tr>
  <td style="padding:8px;font-weight:700">${p.rank}. ${escapeHtml(p.ticker)}</td>
  <td style="padding:8px">${p.entryPrice.toFixed(2)}</td>
  <td style="padding:8px;color:#16a34a">${p.targetPrice.toFixed(2)}</td>
  <td style="padding:8px;color:#dc2626">${p.stopLoss.toFixed(2)}</td>
  <td style="padding:8px">${p.confidenceScore.toFixed(0)}%</td>
  <td style="padding:8px">${p.riskRating}</td>
</tr><tr><td colspan="6" style="padding:0 8px 12px;color:#555;font-size:13px">${escapeHtml(p.reason)}</td></tr>`,
    )
    .join("");
  return `<div style="font-family:system-ui,sans-serif;max-width:640px">
<h2>Daily 5 Stocks — ${date}</h2>
<table style="border-collapse:collapse;width:100%;font-size:14px">
<tr style="text-align:left;border-bottom:1px solid #ddd"><th style="padding:8px">Ticker</th><th style="padding:8px">Entry</th><th style="padding:8px">Target</th><th style="padding:8px">Stop</th><th style="padding:8px">Conf.</th><th style="padding:8px">Risk</th></tr>
${rows}</table>
<p><a href="${env.appUrl()}">Open dashboard →</a></p>
<p style="color:#888;font-size:12px">${DISCLAIMER}</p></div>`;
}

async function sendEmail(date: string, picks: AlertPick[]) {
  const key = env.resendKey();
  if (!key) return "email: not configured";
  const subs = await prisma.subscriber.findMany({ where: { channel: "email", active: true, email: { not: null } } });
  if (!subs.length) return "email: no subscribers";
  // Resend batch endpoint accepts up to 100 messages per call.
  for (let i = 0; i < subs.length; i += 100) {
    await fetchJson("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(
        subs.slice(i, i + 100).map((s) => ({
          from: env.alertFrom(),
          to: [s.email],
          subject: `Daily 5 Stocks — ${date}: ${picks.map((p) => p.ticker).join(", ")}`,
          html: htmlSummary(date, picks),
          text: textSummary(date, picks),
        })),
      ),
    });
  }
  return `email: sent to ${subs.length}`;
}

async function sendTelegram(date: string, picks: AlertPick[]) {
  const token = env.telegramToken();
  const chatId = env.telegramChatId();
  if (!token || !chatId) return "telegram: not configured";
  await fetchJson(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: textSummary(date, picks), disable_web_page_preview: true }),
  });
  return "telegram: sent";
}

async function sendPush(date: string, picks: AlertPick[]) {
  const pub = env.vapidPublic();
  const priv = env.vapidPrivate();
  if (!pub || !priv) return "push: not configured";
  webpush.setVapidDetails(env.vapidSubject(), pub, priv);
  const subs = await prisma.subscriber.findMany({ where: { channel: "push", active: true } });
  const payload = JSON.stringify({
    title: `Today's 5: ${picks.map((p) => p.ticker).join(" · ")}`,
    body: "Pre-market picks are live. Educational only — not financial advice.",
    url: env.appUrl(),
  });
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      if (!s.pushEndpoint || !s.pushKeys) return;
      try {
        await webpush.sendNotification(
          { endpoint: s.pushEndpoint, keys: s.pushKeys as { p256dh: string; auth: string } },
          payload,
        );
        sent++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // 404/410 = subscription expired → deactivate
        if (status === 404 || status === 410) {
          await prisma.subscriber.update({ where: { id: s.id }, data: { active: false } });
        }
      }
    }),
  );
  return `push: sent ${sent}/${subs.length} (${date})`;
}

export async function publishAlerts(date: string, picks: AlertPick[], prefs: Preferences): Promise<string[]> {
  const tasks: Array<Promise<string>> = [];
  if (prefs.emailAlerts) tasks.push(sendEmail(date, picks));
  if (prefs.telegramAlerts) tasks.push(sendTelegram(date, picks));
  if (prefs.pushAlerts) tasks.push(sendPush(date, picks));
  const results = await Promise.allSettled(tasks);
  return results.map((r) => (r.status === "fulfilled" ? r.value : `alert failed: ${(r.reason as Error).message}`));
}
