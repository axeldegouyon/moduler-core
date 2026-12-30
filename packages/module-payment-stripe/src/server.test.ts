import { sampleContext } from "@moduler/tests/contracts";
import { expect, it } from "vitest";
import stripe from "./index.ts";
import createStripe from "./server.ts";

const settings = { publishableKey: "pk_test_sample" };
const secrets = { secretKey: "sk_test_sample", webhookSecret: "whsec_sample" };
const build = (more: object = {}) =>
  createStripe(sampleContext(stripe, { settings, secrets: { ...secrets, ...more } }) as never);

it("takes payments and keeps cards, and pays the affiliates once Stripe Connect is known", () => {
  const payments = build();
  expect(payments.cards).toBeDefined();
  expect(payments.payouts).toBeUndefined();
  expect(build({ connectWebhookSecret: "whsec_connect" }).payouts).toBeDefined();
});

it("knows the test mode by the key", () => {
  expect(build().disputeUrl!("dp_1")).toContain("/test/");
  expect(build({ secretKey: "sk_live_sample" }).disputeUrl!("dp_1")).not.toContain("/test/");
});

it("never quotes a secret key written in the place of the publishable one", () => {
  const refuse = () =>
    sampleContext(stripe, { settings: { publishableKey: "sk_test_x" }, secrets });
  expect(refuse).toThrow("publishable key");
  expect(refuse).not.toThrow("sk_test_x");
});
