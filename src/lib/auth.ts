/**
 * Minimal single-tenant admin protection (HTTP Basic, user "admin", password = ADMIN_PASSWORD).
 * For a multi-user SaaS, replace with Auth.js / Clerk and per-user rows.
 */

/** Constant-time string comparison (Edge-runtime safe). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function isAuthorizedBasic(header: string | null, password: string | undefined): boolean {
  if (!password) return process.env.NODE_ENV !== "production"; // open in dev, locked in prod if unset
  if (!header?.startsWith("Basic ")) return false;
  try {
    const [user, pass] = atob(header.slice(6)).split(":");
    return user === "admin" && safeEqual(pass ?? "", password);
  } catch {
    return false;
  }
}

/** For cron routes: Vercel sends `Authorization: Bearer $CRON_SECRET`. */
export function isAuthorizedCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  const auth = req.headers.get("authorization") ?? "";
  return safeEqual(auth, `Bearer ${secret}`);
}

/** Use at the top of every mutating server action. */
export async function requireAdmin() {
  const { headers } = await import("next/headers");
  const h = await headers();
  if (!isAuthorizedBasic(h.get("authorization"), process.env.ADMIN_PASSWORD)) {
    throw new Error("Unauthorized");
  }
}
