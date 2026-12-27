import { sampleContext } from "@modulerjs/config/testing";
import { expect, it } from "vitest";
import stripe from "./index.ts";
import createStripe from "./server.ts";

const settings = { publishableKey: "pk_test_sample" };
const secrets = { secretKey: "sk_test_sample", webhookSecret: "whsec_sample" };
const build = (more: object = {}) =>
  createStripe(sampleContext(stripe, { settings, secrets: { ...secrets, ...more } }) as never);

it("takes payments with Medusa's provider, and reads disputes", () => {
  const { createProvider, disputes, payouts } = build();
  expect(createProvider({ logger: console })).toHaveProperty("initiatePayment");
  expect(disputes?.provider).toBe("STRIPE");
  expect(payouts).toBeUndefined();
});

it("pays the affiliates once the webhook of Stripe Connect is known", () => {
  expect(build({ connectWebhookSecret: "whsec_connect" }).payouts?.provider).toBe("STRIPE");
});

it("never quotes a secret key written in the place of the publishable one", () => {
  const refuse = () =>
    sampleContext(stripe, { settings: { publishableKey: "sk_test_x" }, secrets });
  expect(refuse).toThrow("publishable key");
  expect(refuse).not.toThrow("sk_test_x");
});
