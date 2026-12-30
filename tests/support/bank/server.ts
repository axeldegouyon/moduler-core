import { defineServer, type KnownPayment } from "@moduler/contracts";
import { SandboxPayments } from "./adapter.js";
import paymentSandbox from "./index.js";

export {
  type SandboxAnswer,
  type SandboxDispute,
  type SandboxOptions,
  SandboxPayments,
} from "./adapter.js";
export { SandboxPayouts } from "./payouts.js";
export type { SignedMessage } from "./signature.js";

/** The customer finds out after a while. */
const CONTEST_AFTER_MS = 3_000;

export default defineServer(paymentSandbox, ({ settings: { answer }, signingSecret: secret }) => {
  const adapter = new SandboxPayments({
    ...{ answer, secret },
    contest: (payment) => void setTimeout(() => send(payment), CONTEST_AFTER_MS).unref(),
  });
  /** Send the message that a real service would send to the store. */
  const send = ({ ref, amount, currencyCode }: KnownPayment): void => {
    const { rawBody, headers } = adapter.signDispute({ ref, amount, currencyCode, status: "OPEN" });
    const address = `http://localhost:${process.env.PORT || 9000}/hooks/payment/sandbox`;
    // A store that has just stopped misses a dispute that does not exist.
    fetch(address, { method: "POST", headers, body: rawBody }).catch(() => undefined);
  };
  return adapter;
});
