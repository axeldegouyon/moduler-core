import { defineIntegration, z } from "@modulerjs/config";

/** Payments that move no money. For development only: every order is free. */
export const paymentSandbox = defineIntegration({
  family: "payments",
  name: "sandbox",
  settings: z.strictObject({
    /** What the bank answers to a customer who pays: `accept` or `decline`. */
    answer: z.enum(["accept", "decline"]).default("accept"),
  }),
  forBrowser: () => ({}),
});
