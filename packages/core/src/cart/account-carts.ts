import type { RegionSetup, StoreConfig } from "@moduler/contracts";
import type { Choices, OneClickSummary } from "@moduler/contracts/shop";
import type { CustomerAddressRecord, CustomerRecord } from "../customers/index.js";
import type { Kinds } from "../kernel/index.js";
import type { Address } from "../platform/address.js";
import type { Changes } from "../platform/changes.js";
import { json } from "../platform/database.js";
import { notAllowed } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import type { CartContent, CartPricing, PricedCart } from "./pricing.js";

/** What a signed-in customer buys without the pages of the checkout. */
export interface AccountPurchase {
  customer: CustomerRecord;
  /** Where to deliver, from the address book. */
  address: CustomerAddressRecord;
  items: readonly {
    variant_id: string;
    quantity: number;
    /** Set when the customer agreed to it before. */
    unit_price?: number;
    /** What the price depends on in the modules, by their name. */
    choices?: Choices;
  }[];
  /** The way to ship. The cheapest one replaces it when it is not offered any more. */
  methodId?: string | null;
  /** `ONE_CLICK`, or the name of the module that charges the customer. */
  kind: string;
}

interface Dependencies {
  changes: Changes;
  pricing: Pick<CartPricing, "price">;
  kinds: Pick<Kinds, "delivered">;
  config: Pick<StoreConfig, "regions" | "defaultLocale">;
}

/** Builds the carts that are ready to be paid with a saved card. */
export class AccountCarts {
  /** @param deps The database, the prices and the regions. */
  constructor(private readonly deps: Dependencies) {}

  /** @param address An address. @returns The region that delivers there. @throws {StoreError} If there is none. */
  regionFor(address: Pick<Address, "country_code">): RegionSetup {
    const { regions } = this.deps.config;
    const region = regions.find(({ countries }) => countries.includes(address.country_code));
    if (!region) throw notAllowed("The store does not ship there");
    return region;
  }

  /**
   * Compute what a purchase costs.
   *
   * @param purchase The purchase.
   * @returns The amounts, shipping included.
   * @throws {StoreError} If something is not sold any more, or cannot be shipped there.
   */
  async price({
    customer,
    address,
    items,
    methodId,
  }: Omit<AccountPurchase, "kind">): Promise<PricedCart> {
    const content: CartContent = {
      region_id: this.regionFor(address).id,
      ...{ locale: this.#localeOf(customer), email: customer.email },
      country_code: address.country_code,
      lines: items.map((item, index) => ({
        ...{ id: String(index), variant_id: item.variant_id, quantity: item.quantity },
        ...{ unit_price: item.unit_price ?? null, choices: item.choices ?? {} },
      })),
      ...{ shipping_method: methodId ?? null, needsShipping: true, code: null },
    };
    const priced = await this.deps.pricing.price(content);
    if (priced.lines.length < items.length) throw notAllowed("This product is not sold any more");
    if (!priced.shipping && this.deps.kinds.delivered(priced.lines).length > 0) {
      throw notAllowed("No shipping method for this address");
    }
    return priced;
  }

  /**
   * Write the cart of a purchase.
   *
   * @param purchase The purchase.
   * @returns Its id and what it costs.
   */
  async build(purchase: AccountPurchase): Promise<{ id: string; priced: PricedCart }> {
    const { customer, address, items, kind } = purchase;
    const priced = await this.price(purchase);
    const { region, shipping } = priced;
    const id = newId("cart");
    await this.deps.changes.run(async (db) => {
      await db
        .insertInto("cart")
        .values({
          ...{ id, kind, region_id: region.id, currency_code: region.currency },
          ...{ locale: this.#localeOf(customer), customer_id: customer.id, email: customer.email },
          shipping_address: json(addressOf(address)),
          shipping_method_id: shipping?.quote.methodId ?? null,
          subject_id: customer.subject_id,
        })
        .execute();
      await db
        .insertInto("cart_line")
        .values(
          items.map((item) => ({
            ...{ id: newId("item"), cart_id: id, variant_id: item.variant_id },
            ...{ quantity: item.quantity, unit_price: item.unit_price ?? null },
            choices: json(item.choices ?? {}),
          })),
        )
        .execute();
    });
    return { id, priced };
  }

  /** @param customer A customer. @returns The language that they read. */
  #localeOf({ locale }: CustomerRecord): string {
    return locale ?? this.deps.config.defaultLocale;
  }
}

/** @param id A cart. @param priced What it costs. @param address Where it goes. @returns What the customer confirms before they pay in one click. */
export function summarize(
  id: string,
  priced: PricedCart,
  address: Address,
): OneClickSummary["cart"] {
  return {
    ...{ id, currency_code: priced.currency_code, item_total: priced.item_total },
    ...{ discount_total: priced.discount_total, shipping_total: priced.shipping_total },
    ...{ tax_total: priced.tax_total, total: priced.total },
    items: priced.lines.map(({ title, variant_title, quantity, total }) => ({
      ...{ title, variant_title, quantity, total },
    })),
    shipping_method: priced.shipping?.quote.name ?? "",
    address: {
      name: `${address.first_name} ${address.last_name}`.trim(),
      address_1: address.address_1,
      postal_code: address.postal_code,
      city: address.city,
      country: address.country_code,
    },
  };
}

/** @param row An address of the book. @returns The address alone. */
function addressOf(row: CustomerAddressRecord): Address {
  const { first_name, last_name, company, address_1, address_2, postal_code, city } = row;
  const { province, country_code, phone } = row;
  return {
    ...{ first_name, last_name, company, address_1, address_2, postal_code, city },
    ...{ province, country_code, phone },
  };
}
