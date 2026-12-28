import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const TOLERANCE_S = 300;

/**
 * Tell whether Stripe signed a webhook.
 *
 * @param rawBody The exact body received.
 * @param header Stripe's signature header.
 * @param secret The secret of the webhook endpoint.
 * @returns True when the signature matches and is recent.
 */
export function isSignedByStripe(rawBody: string, header: unknown, secret: string): boolean {
  if (typeof header !== "string") return false;
  const parts = header.split(",").map((part) => part.split("=", 2) as [string, string]);
  const timestamp = Number(parts.find(([key]) => key === "t")?.[1]);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > TOLERANCE_S) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  return parts.some(([key, value]) => key === "v1" && safeEqual(value ?? "", expected));
}

/** @param a A text. @param b Another. @returns Whether they are equal, in constant time. */
function safeEqual(a: string, b: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}
