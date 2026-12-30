import { createHmac } from "node:crypto";
import type { DeliveryResult } from "@moduler/contracts";
import { decrypt } from "../platform/crypto.js";
import { ForbiddenDestinationError, postToPublicHttps } from "../platform/public-https.js";

/** Carries when a call was made, and what proves that the store made it. */
export const SIGNATURE_HEADER = "x-moduler-signature";
const TIMEOUT_MS = 10_000;

/** Sends a signed call to an address of the store. */
export type SignedPost = (
  endpoint: { url: string; secret_encrypted: string },
  content: object,
) => Promise<DeliveryResult>;

/** @param body What is sent. @param secret The one of the receiver. @param time In seconds. @returns The signature. */
function signatureOf(body: string, secret: string, time: number): string {
  const signature = createHmac("sha256", secret).update(`${time}.${body}`).digest("hex");
  return `t=${time},v1=${signature}`;
}

/**
 * Prepare the calls to the webhooks.
 *
 * @param encryptionKey Opens their secrets.
 * @param post Sends a request to a public address, and to no other.
 * @returns What sends a call.
 */
export function signedPost(encryptionKey: string, post = postToPublicHttps): SignedPost {
  return async ({ url, secret_encrypted }, content) => {
    const body = JSON.stringify(content);
    const secret = decrypt(secret_encrypted, encryptionKey);
    const headers = {
      "content-type": "application/json",
      "user-agent": "Moduler-Webhooks/1",
      [SIGNATURE_HEADER]: signatureOf(body, secret, Math.floor(Date.now() / 1000)),
    };
    try {
      const status = await post(url, body, headers, TIMEOUT_MS);
      return { status: status >= 200 && status < 300 ? "SENT" : "RETRY", responseCode: status };
    } catch (error) {
      if (error instanceof ForbiddenDestinationError) return { status: "RETRY", responseCode: 0 };
      return { status: "RETRY" };
    }
  };
}
