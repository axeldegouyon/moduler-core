import { sampleContext } from "@moduler/tests/contracts";
import { expect, it } from "vitest";
import paypal from "./index.ts";
import createPayPal from "./server.ts";

const settings = { clientId: "client", environment: "live", webhookId: "hook" } as const;
const secrets = { clientSecret: "secret" };
const build = (over: object = {}) =>
  createPayPal(sampleContext(paypal, { settings: { ...settings, ...over }, secrets }) as never);

it("takes payments, and pays the affiliates once the webhook of the payouts is known", () => {
  const payments = build();
  expect(payments.disputeUrl!("PP-D-1")).toContain("https://www.paypal.com/");
  expect(payments.payouts).toBeUndefined();
  expect(build({ payoutsWebhookId: "payouts" }).payouts).toBeDefined();
});

it("gives the browser the public id, and nothing about the keys", () => {
  expect(paypal.forBrowser!(settings)).toEqual({ clientId: "client" });
});
