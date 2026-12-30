import { z } from "zod";

/** How customers fill their cart. */
export const cartSettings = z.strictObject({
  /** What the page of a product offers. "Buy now" goes to the checkout with this product only. */
  buttons: z.enum(["add_to_cart", "buy_now", "both"]).default("add_to_cart"),
  /** Whether the cart has a page of its own. Without it, it leads to the checkout. */
  page: z.boolean().default(true),
  /** What happens to a second code: it takes the place of the first one, or it is refused. */
  secondCode: z.enum(["replace", "refuse"]).default("replace"),
});
