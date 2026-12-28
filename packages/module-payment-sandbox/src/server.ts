import type { Logger } from "@medusajs/framework/types";
import { defineServer } from "@moduler/config";
import { SandboxDisputes } from "./disputes.ts";
import paymentSandbox from "./index.ts";
import { SandboxPayouts } from "./payouts.ts";
import { type SandboxPayment, SandboxPaymentProvider } from "./service.ts";

export { SandboxDisputes, type SandboxDispute } from "./disputes.ts";
export { SandboxPayouts } from "./payouts.ts";
export {
  type SandboxPayment,
  type SandboxPaymentOptions,
  SandboxPaymentProvider,
} from "./service.ts";
export type { SignedMessage } from "./signature.ts";

/** The order must be written before its payment is contested. */
const CONTEST_AFTER_MS = 3_000;

export default defineServer(paymentSandbox, ({ settings: { answer }, signingSecret }) => {
  const disputes = new SandboxDisputes(signingSecret);
  /** Send the message that a real service would send to the store. */
  const send = async ({ id, amount, currency }: SandboxPayment) => {
    const { rawBody, headers } = disputes.sign({ paymentId: id, amount, currency, status: "OPEN" });
    const address = `http://localhost:${process.env.PORT || 9000}/hooks/payment/sandbox_sandbox`;
    await fetch(address, { method: "POST", headers, body: rawBody });
  };
  return {
    createProvider: (cradle) =>
      new SandboxPaymentProvider(cradle, {
        answer,
        contest: (payment) => {
          const contest = () =>
            send(payment).catch((error: Error) =>
              (cradle.logger as Logger).error("The sandbox could not contest a payment", error),
            );
          setTimeout(contest, CONTEST_AFTER_MS).unref();
        },
      }),
    disputes,
    payouts: new SandboxPayouts({ secret: signingSecret, isRefused: answer === "decline" }),
  };
});
