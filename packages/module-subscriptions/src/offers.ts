import {
  anyOf,
  invalid,
  notAllowed,
  type OwnDb,
  type SavedProduct,
  type StoreHooks,
  unauthorized,
} from "@moduler/core/module";
import { z } from "@moduler/sdk";
import type { Choices } from "@moduler/sdk/shop";
import subscriptionsModule from "./index.ts";
import { subscriptionPrice } from "./price.ts";
import type { SubscriptionTables } from "./tables.ts";

type Db = OwnDb<SubscriptionTables>;
type Hook<Name extends keyof StoreHooks> = StoreHooks<SubscriptionTables>[Name];

const choiceSchema = z.strictObject({ interval_days: z.number().int().positive().max(3650) });
/** The days between two deliveries that a product offers: each one once, the shortest first. */
const fieldsSchema = z.strictObject({
  intervals: z
    .array(z.number().int().min(1).max(3650))
    .max(20)
    .transform((intervals) => [...new Set(intervals)].sort((a, b) => a - b)),
});

/** @param choices What was chosen for a line. @returns The days between two deliveries; undefined when it is bought once. */
export function intervalOf(choices: Choices): number | undefined {
  const choice = choices[subscriptionsModule.name] as z.output<typeof choiceSchema> | undefined;
  return choice?.interval_days;
}

/** @param interval_days The days between two deliveries. @returns The choice that a line keeps. */
export const choiceOf = (interval_days: number): Choices => ({
  [subscriptionsModule.name]: { interval_days },
});

/** Which products are delivered again and again, and at which price. */
export class SubscriptionOffers {
  private readonly settings: { discountPercent: number; noticeDays: number };

  /** @param settings The discount and the notice. */
  constructor(settings: { discountPercent: number; noticeDays: number }) {
    this.settings = settings;
  }

  /** @param db The database. @param variantIds Variants. @returns The intervals that each one is offered at. */
  async ofVariants(db: Db, variantIds: readonly string[]): Promise<Map<string, number[]>> {
    if (variantIds.length === 0) return new Map();
    const rows = await db
      .selectFrom("variant")
      .innerJoin("subscription_offer", "subscription_offer.product_id", "variant.product_id")
      .select(["variant.id", "subscription_offer.intervals"])
      .where("variant.id", "=", anyOf(variantIds))
      .execute();
    return new Map(rows.map(({ id, intervals }) => [id, intervals]));
  }

  /** @param db The database. @param ids Products. @returns The intervals of those that have some, by product. */
  async ofProducts(db: Db, ids: readonly string[]): Promise<Map<string, number[]>> {
    const rows = await db
      .selectFrom("subscription_offer")
      .select(["product_id", "intervals"])
      .where("product_id", "=", anyOf(ids))
      .execute();
    return new Map(rows.map(({ product_id, intervals }) => [product_id, intervals]));
  }

  /**
   * Keep the intervals of a product.
   *
   * @param db The transaction that writes it.
   * @param product The product. Without anything for this module, it keeps its intervals.
   * @throws {StoreError} If an interval leaves no time to announce the next delivery.
   */
  async save(db: Db, { id, modules }: SavedProduct): Promise<void> {
    const given = modules[subscriptionsModule.name];
    if (given === undefined) return;
    const result = fieldsSchema.safeParse(given);
    if (!result.success) throw invalid("Subscription intervals are whole days, from 1 to 3650");
    const { intervals } = result.data;
    const { noticeDays } = this.settings;
    if (intervals.some((days) => days <= noticeDays)) {
      throw invalid(`A subscription interval must be longer than the notice of ${noticeDays} days`);
    }
    if (intervals.length === 0) {
      await db.deleteFrom("subscription_offer").where("product_id", "=", id).execute();
      return;
    }
    await db
      .insertInto("subscription_offer")
      .values({ product_id: id, intervals })
      .onConflict((conflict) => conflict.column("product_id").doUpdateSet({ intervals }))
      .execute();
  }

  /** Checks the interval that a customer chose. Only an account has a page where it can be stopped. */
  readonly check: Hook<"cart.adding"> = async (db, { variant_id, choices, customer_id }) => {
    const given = choices[subscriptionsModule.name];
    if (given === undefined) return undefined;
    const choice = choiceSchema.safeParse(given);
    if (!choice.success) throw invalid("Choose the days between two deliveries");
    if (!customer_id) throw unauthorized("Sign in to subscribe");
    const offered = (await this.ofVariants(db, [variant_id])).get(variant_id) ?? [];
    if (offered.length === 0) throw notAllowed("This product has no subscription");
    if (!offered.includes(choice.data.interval_days)) {
      throw notAllowed("This interval is not offered");
    }
    return choice.data;
  };

  /** Gives the subscribers their price. */
  readonly price: Hook<"cart.prices"> = async (_db, { currency, lines }) =>
    new Map(
      lines.flatMap(({ id, unit_price, choices }) =>
        unit_price !== null && intervalOf(choices)
          ? [[id, subscriptionPrice(unit_price, currency, this.settings.discountPercent)] as const]
          : [],
      ),
    );
}
