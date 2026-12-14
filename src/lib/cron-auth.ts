import { timingSafeEqual } from "node:crypto";

/**
 * Whether a request to a cron route came from Vercel's scheduler.
 *
 * Once CRON_SECRET is set on the Vercel project, Vercel sends
 * `Authorization: Bearer <CRON_SECRET>` with every scheduled call. Anything
 * else is refused, and so is everything when the secret is unset or too short
 * to be one: the route fails closed rather than running for anyone who finds it.
 */
export function isAuthorizedCron(authorization: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 16 || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(authorization);
  return got.length === expected.length && timingSafeEqual(got, expected);
}
