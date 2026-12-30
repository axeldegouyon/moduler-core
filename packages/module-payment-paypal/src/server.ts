import { defineServer } from "@moduler/sdk/service";
import { PayPalPayments } from "./adapter.ts";
import { PayPalClient } from "./client.ts";
import paypal from "./index.ts";
import { PayPalPayoutsGateway } from "./payouts.ts";

export default defineServer(paypal, ({ settings, secrets }) => {
  const { clientId, environment, webhookId, payoutsWebhookId } = settings;
  const client = new PayPalClient({ clientId, environment, clientSecret: secrets.clientSecret! });
  return new PayPalPayments(
    client,
    { webhookId, environment },
    payoutsWebhookId ? new PayPalPayoutsGateway(client, payoutsWebhookId) : undefined,
  );
});
