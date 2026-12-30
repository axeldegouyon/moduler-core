import { defineModule, z } from "@moduler/contracts";

/** Payments that move no money. For development only: every order is free. */
export const paymentSandbox = defineModule({
  family: "payment",
  name: "sandbox",
  title: "Sandbox",
  isSandbox: true,
  settings: z.strictObject({
    /**
     * What the bank answers to a customer who pays. With `contest`, it accepts, then the customer
     * contests the payment once it is captured. The payouts are refused with `decline` only.
     */
    answer: z.enum(["accept", "decline", "contest"]).default("accept"),
  }),
  methods: ["Test"],
  payoutAccount: "email",
  keepsCards: true,
  forBrowser: () => ({}),
});

export default paymentSandbox;
