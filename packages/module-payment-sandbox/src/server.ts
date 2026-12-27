import { type PaymentContext, type PaymentProviderModule, settingsOf } from "@modulerjs/config";
import { paymentSandbox } from "./index.js";
import type { SandboxPaymentOptions } from "./provider.js";

/**
 * Declare the provider of the sandbox to Medusa.
 *
 * @param context The store config.
 * @returns The provider.
 * @throws {Error} If the store does not use the sandbox.
 */
export function sandboxPayments({ config }: Pick<PaymentContext, "config">): PaymentProviderModule {
  const { answer } = settingsOf(config, paymentSandbox);
  return {
    resolve: "@modulerjs/module-payment-sandbox/provider",
    options: { answer } satisfies SandboxPaymentOptions,
  };
}
