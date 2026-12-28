import { createHmac, timingSafeEqual } from "node:crypto";

const HEADER = "x-sandbox-signature";

/** A message, as a service would send it. */
export interface SignedMessage {
  rawBody: string;
  headers: Record<string, string>;
}

/** @param secret The secret of the store. @param rawBody The body. @returns Its signature. */
function signatureOf(secret: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`payment-sandbox:${rawBody}`).digest("hex");
}

/** @param secret The secret of the store. @param message What to say. @returns The message. */
export function signMessage(secret: string, message: object): SignedMessage {
  const rawBody = JSON.stringify(message);
  const headers = { "content-type": "application/json", [HEADER]: signatureOf(secret, rawBody) };
  return { rawBody, headers };
}

/**
 * Read a message, once its signature is checked.
 *
 * @param secret The secret of the store.
 * @param rawBody The exact body received.
 * @param headers The headers received.
 * @returns What it says, or null when the sandbox did not sign it.
 */
export function readMessage<T>(
  secret: string,
  rawBody: string,
  headers: Readonly<Record<string, unknown>>,
): T | null {
  const given = Buffer.from(String(headers[HEADER] ?? ""));
  const expected = Buffer.from(signatureOf(secret, rawBody));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return JSON.parse(rawBody) as T;
}
