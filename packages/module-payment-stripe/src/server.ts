import { defineServer } from "@moduler/sdk/service";
import { StripePayments } from "./adapter.ts";
import { StripeClient } from "./client.ts";
import stripe from "./index.ts";
import { StripeConnectGateway } from "./payouts.ts";

export default defineServer(stripe, ({ settings, secrets }) => {
  const { connectWebhookSecret } = secrets;
  const secretKey = secrets.secretKey!;
  const client = new StripeClient(secretKey);
  return new StripePayments(
    client,
    {
      webhookSecret: secrets.webhookSecret!,
      paymentMethodConfiguration: settings.paymentMethodConfiguration,
      isTest: /^(sk|rk)_test_/.test(secretKey),
    },
    connectWebhookSecret ? new StripeConnectGateway(client, connectWebhookSecret) : undefined,
  );
});
