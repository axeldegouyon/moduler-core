import type { ProductKindAbout } from "@moduler/contracts";
import type { PricedCart } from "../cart/index.js";
import type { WholeOrder } from "../orders/index.js";
import type { Db } from "../platform/database.js";
import { invalid } from "../platform/errors.js";
import type { OwnDb } from "./own-tables.js";

/** What has to be delivered. */
export interface DeliveryRequest {
  countryCode: string;
  currencyCode: string;
  now: Date;
  /** What all the items of the cart cost, from which the delivery may be free. */
  total: number;
  lines: readonly { variant_id: string; quantity: number }[];
}

/** A way to deliver it. */
export interface DeliveryOption {
  methodId: string;
  methodCode: string;
  name: string;
  /** What the customer pays, VAT included. */
  price: number;
  currencyCode: string;
  /** What it costs to the store. */
  cost: number;
  /** ISO dates, without a time. */
  estimate: { from: string; to: string };
}

/** Units of a line of an order. */
export interface LineQuantity {
  /** The line. */
  id: string;
  quantity: number;
}

/** A parcel that a customer can follow. */
export interface FollowedParcel {
  carrier: string;
  number: string;
  url: string | null;
}

/**
 * What a module does for the products of its kind, such as what is shipped or what is downloaded.
 * A product has one kind, which is the name of its module. The orders that it receives only have
 * the lines of its kind. Except where it is said, nothing here may call another server.
 */
export interface ProductKind<Own extends object = object> {
  /**
   * @returns How many units of its variants can be sold now, infinity when there is no limit. A
   *   variant that it does not know is left out, and cannot be bought.
   */
  available(
    db: OwnDb<Own>,
    input: { ids: readonly string[] },
  ): Promise<ReadonlyMap<string, number>>;
  /** @returns What prevents a product from being published, in English; empty when nothing does. */
  missing?(db: OwnDb<Own>, input: { id: string }): Promise<readonly string[]>;
  /** @returns The ways to deliver it, the cheapest first. For a kind that goes to an address. */
  deliveries?(db: OwnDb<Own>, request: DeliveryRequest): Promise<DeliveryOption[]>;
  /** @returns The total of a cart from which the delivery is free; null when it never is. */
  freeDeliveryFrom?(currency: string): number | null;
  /** An order is placed. The kind writes down what it will have to do. */
  place(
    db: OwnDb<Own>,
    input: { order: WholeOrder; shipping: PricedCart["shipping"] },
  ): Promise<void>;
  /**
   * Keeps what the order takes. It is the last thing that the transaction of an order does, because
   * the other orders wait for it.
   *
   * @throws {StoreError} If something is missing: the order is then not placed.
   */
  reserve?(db: OwnDb<Own>, input: { order: WholeOrder }): Promise<void>;
  /** An order is paid: the kind can do its part. It may be told again, and then does nothing. */
  fulfil(db: OwnDb<Own>, input: { order: WholeOrder }): Promise<void>;
  /**
   * An order is about to be cancelled. It runs before the transaction, so it can ask a service.
   *
   * @returns What is written in the transaction that cancels the order.
   * @throws {StoreError} If it is too late.
   */
  cancel(
    db: OwnDb<Own>,
    input: { order: WholeOrder; by: string | null },
  ): Promise<(db: OwnDb<Own>) => Promise<void>>;
  /**
   * A customer withdraws from what they already have. It runs outside of a transaction, so it can
   * ask a service.
   *
   * @returns How they give it back, when it is known.
   */
  takeBack?(
    db: OwnDb<Own>,
    input: { order: WholeOrder; items: readonly LineQuantity[]; statementId: string },
  ): Promise<{ instructions: string | null }>;
  /** @returns How to follow the delivery of an order. */
  parcels?(
    db: OwnDb<Own>,
    input: { orderId: string },
  ): Promise<{ parcels: FollowedParcel[]; plannedAt: Date | null }>;
}

/** A module that brings a kind of product. */
export interface KindOwner {
  /** The name of the module, which is the one of the kind. */
  name: string;
  title: string;
  isActive: boolean;
  about: ProductKindAbout;
  kind: ProductKind;
  /** Gives the module a database that knows its own tables. */
  scope<Database extends Db>(db: Database): Database;
}

/** The part of a kind in an order. */
export interface KindPart {
  name: string;
  kind: ProductKind;
  /** The order, with the lines of this kind only. */
  order: WholeOrder;
}

/** @param owner A module. @returns Its kind, which receives the database that it knows. */
function scoped({ kind, scope }: KindOwner): ProductKind {
  const own = Object.fromEntries(
    Object.entries(kind).map(([name, run]) => [
      name,
      name === "freeDeliveryFrom"
        ? run
        : (db: Db, input: never) => (run as (db: Db, input: never) => unknown)(scope(db), input),
    ]),
  ) as unknown as ProductKind;
  return {
    ...own,
    cancel: async (db, input) => {
      const finish = await own.cancel(db, input);
      return (transaction) => finish(scope(transaction));
    },
  };
}

/** The kinds of products that the store has. The core never names one: it asks them all. */
export class Kinds {
  #owners: readonly KindOwner[] = [];

  /** @param owners The modules that bring one, whether they are on or not. */
  use(owners: readonly KindOwner[]): void {
    this.#owners = owners.map((owner) => ({ ...owner, kind: scoped(owner) }));
  }

  /** The kinds that can be sold now. */
  get names(): string[] {
    return this.#active.map(({ name }) => name);
  }

  /** What an operator can choose for a new product. */
  get choices(): { name: string; title: string }[] {
    return this.#active.map(({ name, title }) => ({ name, title }));
  }

  get #active(): KindOwner[] {
    return this.#owners.filter(({ isActive }) => isActive);
  }

  /**
   * Choose the kind of a new product.
   *
   * @param wanted What was asked; the first kind of the store when nothing was.
   * @returns Its name.
   * @throws {StoreError} If the store does not have it.
   */
  choose(wanted?: string): string {
    const kind = wanted ?? this.names[0];
    if (kind && this.isOn(kind)) return kind;
    throw invalid(
      kind ? `The module ${kind} is not turned on` : "Turn on a module for a kind of product first",
    );
  }

  /** @param name A kind. @returns Whether it can be sold now. */
  isOn(name: string): boolean {
    return this.names.includes(name);
  }

  /** @param name A kind. @returns What the law and the checkout ask for it; null when its module is gone. */
  about(name: string): ProductKindAbout | null {
    return this.#owners.find((owner) => owner.name === name)?.about ?? null;
  }

  /** @param lines Lines of a cart or of an order. @returns Those that go to an address. */
  delivered<Line extends { kind: string }>(lines: readonly Line[]): Line[] {
    return lines.filter(({ kind }) => this.about(kind)?.isDelivered);
  }

  /**
   * Read how many units can be sold.
   *
   * @param db The database.
   * @param ids The variants.
   * @returns The units by id: infinity without a limit, and nothing for what cannot be bought.
   */
  async available(db: Db, ids: readonly string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const answers = await Promise.all(this.#active.map(({ kind }) => kind.available(db, { ids })));
    return new Map(answers.flatMap((units) => [...units]));
  }

  /** @param db The transaction. @param product A product. @returns What prevents it from being published. */
  async missing(db: Db, { id, kind }: { id: string; kind: string }): Promise<readonly string[]> {
    const owner = this.#active.find(({ name }) => name === kind);
    if (!owner) return [`the module ${kind} is not turned on`];
    return (await owner.kind.missing?.(db, { id })) ?? [];
  }

  /** @param db The database. @param request What has to be delivered. @returns The ways to do it. */
  async deliveries(
    db: Db,
    request: Omit<DeliveryRequest, "lines"> & {
      lines: readonly { variant_id: string; quantity: number; kind: string }[];
    },
  ): Promise<DeliveryOption[]> {
    const lines = this.delivered(request.lines);
    // One module delivers a cart: two parcels with two prices would need two choices.
    const [first] = lines;
    const owner = this.#active.find(({ name, kind }) => name === first?.kind && kind.deliveries);
    return (await owner?.kind.deliveries!(db, { ...request, lines })) ?? [];
  }

  /** @param currency A currency. @returns The total from which the delivery is free, or null. */
  freeDeliveryFrom(currency: string): number | null {
    for (const { kind } of this.#active) {
      const from = kind.freeDeliveryFrom?.(currency);
      if (from !== undefined && from !== null) return from;
    }
    return null;
  }

  /**
   * Divide an order between the kinds that it holds. A module that is turned off still finishes
   * what it had started.
   *
   * @param order The order.
   * @returns One part per kind whose module the store has.
   */
  partsOf(order: WholeOrder): KindPart[] {
    return this.#owners.flatMap(({ name, kind }) => {
      const lines = order.lines.filter((line) => line.kind === name);
      return lines.length > 0 ? [{ name, kind, order: { ...order, lines } }] : [];
    });
  }

  /** @param db The database. @param order An order. @returns How to follow what it delivers. */
  async parcels(
    db: Db,
    order: WholeOrder,
  ): Promise<{ parcels: FollowedParcel[]; plannedAt: Date | null }> {
    const found = await Promise.all(
      this.partsOf(order).map(({ kind }) => kind.parcels?.(db, { orderId: order.id })),
    );
    const known = found.filter((one) => one !== undefined);
    return {
      parcels: known.flatMap(({ parcels }) => parcels),
      plannedAt: known.find(({ plannedAt }) => plannedAt)?.plannedAt ?? null,
    };
  }
}
