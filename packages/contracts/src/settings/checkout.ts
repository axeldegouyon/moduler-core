import { z } from "zod";

/** How customers order. */
export const checkoutSettings = z.strictObject({
  /** "No checkout": nobody can order. A new store is not ready to sell. */
  disabled: z.boolean().default(true),
  /** Lets a customer buy with their address and a card that they saved. */
  oneClickBuy: z.boolean().default(false),
});
