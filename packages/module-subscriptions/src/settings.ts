import { z } from "@moduler/sdk";

const count = z.number().int().positive();

/** What an operator chooses, with what a new store starts with. */
export const settings = z.strictObject({
  /** What a subscriber pays less than everyone. */
  discountPercent: z.number().min(0).max(100).default(0),
  /** Days between the email that announces a delivery and its charge. */
  noticeDays: count.default(3),
  /** Days a delivery waits when a product is missing. */
  postponeDays: count.default(7),
  /** How many times a card that is refused is charged, the first time included. */
  retryAttempts: count.default(3),
  /** Days over which these attempts are spread. */
  retryDays: count.default(7),
  /** The version of the text that a customer agrees to, kept with their agreement. */
  mandateVersion: z.string().trim().min(1).default("1"),
  /** How long the link of the emails works. */
  linkDays: count.default(30),
});
