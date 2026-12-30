import { currencyCodeSchema, z } from "@moduler/sdk";

const amount = z.number().nonnegative();

/** What an operator chooses, with what a new store starts with. */
export const settings = z.strictObject({
  /** What the customer pays for the delivery, from what it costs at the supplier. */
  price: z
    .discriminatedUnion("type", [
      z.strictObject({ type: z.literal("pass_through") }),
      z.strictObject({
        type: z.literal("markup"),
        percent: amount.default(0),
        fixed: amount.default(0),
      }),
      z.strictObject({ type: z.literal("flat"), amount }),
    ])
    .default({ type: "pass_through" }),
  /** The total of a cart from which the delivery is free, by currency. */
  freeOver: z.record(currencyCodeSchema, amount).default({}),
  /** What the box weighs, besides the products, in grams. */
  packagingAllowanceG: z.number().int().nonnegative().default(0),
  /** How much a rate of the supplier changes before the operators are told, in percent. */
  rateChangeAlertPercent: z.number().positive().default(10),
  /** Failed calls to the supplier before an order waits for an operator. */
  attempts: z.number().int().positive().default(3),
  /** Hours after which an order that waits raises an alert. */
  alertAfterHours: z
    .number()
    .positive()
    .max(24 * 365)
    .default(12),
});

export type PhysicalSettings = z.output<typeof settings>;
