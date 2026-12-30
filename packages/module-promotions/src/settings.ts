import { z } from "@moduler/sdk";

const text = z.string().trim().min(1);
const days = z.number().int().positive();

/** What an operator chooses, with what a new store starts with. */
export const settings = z.strictObject({
  /**
   * The promotion that the last reminder of a cart gives, by its name or by one of its codes.
   * Without one, the reminder gives nothing.
   */
  cartAbandonedOffer: text.optional(),
  /** The same, for a customer who has not bought for a while. */
  customerInactiveOffer: text.optional(),
  /** How long the code of a reminder lasts. */
  offerDays: days.default(7),
  /** How long the codes given to one person are kept once they have ended. */
  keepCodesDays: days.default(90),
});
