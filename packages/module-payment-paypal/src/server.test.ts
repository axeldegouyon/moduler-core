import { sampleContext } from "@modulerjs/config/testing";
import { expect, it } from "vitest";
import paypal from "./index.ts";
import createPayPal, { PayPalProviderService } from "./server.ts";

const settings = { clientId: "client", environment: "live", webhookId: "hook" } as const;
const secrets = { clientSecret: "secret" };
const build = (over: object = {}) =>
  createPayPal(sampleContext(paypal, { settings: { ...settings, ...over }, secrets }) as never);

it("takes payments and reads disputes", () => {
  const { createProvider, disputes, payouts } = build();
  expect(createProvider({})).toBeInstanceOf(PayPalProviderService);
  expect(disputes?.provider).toBe("PAYPAL");
  expect(payouts).toBeUndefined();
});

it("pays the affiliates once the webhook of the payouts is known", () => {
  expect(build({ payoutsWebhookId: "payouts" }).payouts?.provider).toBe("PAYPAL");
});

it("gives the browser the public id, and nothing about the keys", () => {
  expect(paypal.forBrowser!(settings)).toEqual({ clientId: "client" });
});
