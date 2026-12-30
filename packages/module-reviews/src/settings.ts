import { z } from "@moduler/sdk";

const days = z.number().int().positive();

/** What an operator chooses, with what a new store starts with. */
export const settings = z.strictObject({
  /** Days between the delivery of an order and the email that asks for a review. */
  askAfterDays: days.default(14),
  /** How long the link of this email works. */
  linkDays: days.default(30),
});
