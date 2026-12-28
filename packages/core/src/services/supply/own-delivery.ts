import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { dayIn } from "../../lib/day";
import { type DateRange, estimateDelivery } from "../../modules/supply/domain/delivery-estimator";
import { ownRatesSchema } from "../../modules/supply/domain/own-rates";
import type SupplyModuleService from "../../modules/supply/service";
import type { SupplierRecord } from "../../modules/supply/service";
import type { PaidOrder } from "./paid-order";
import type { Suppliers } from "./suppliers";

/** What an order that the store ships itself is made of. */
export interface OwnOrderParts {
  /** Its shipping method, among those of the store. */
  methodId: string;
  /** When it should arrive, if its method has no price any more. */
  estimate: DateRange;
  /** The products of the store, by variant, with what they cost. */
  products: ReadonlyMap<string, { id: string; unit_cost: unknown; currency_code: string }>;
}

/**
 * Prepares an order that the store ships itself. It never asks an operator for anything first:
 * a product or a method that is not known yet is added.
 */
export class OwnDelivery {
  /** @param container Medusa's container. @param supply The supplier orders. @param suppliers Finds the store among the suppliers. @param timeZone Where the store is. */
  constructor(
    private readonly container: MedusaContainer,
    private readonly supply: SupplyModuleService,
    private readonly suppliers: Pick<Suppliers, "own">,
    private readonly timeZone: string,
  ) {}

  /**
   * Find what an order is made of.
   *
   * @param order The order.
   * @returns Its parts.
   */
  async partsOf(order: PaidOrder): Promise<OwnOrderParts> {
    const store = await this.suppliers.own();
    const { methods } = ownRatesSchema.parse(store.settings);
    const method = methods.find(({ code }) => code === order.shippingMethodCode) ?? methods[0]!;
    const [methodId, products] = await Promise.all([
      // An order created in the admin may have no method.
      this.methodOf(store, order.shippingMethodCode || method.code),
      this.productsOf(store, order),
    ]);
    const estimate = estimateDelivery(dayIn(this.timeZone, new Date()), {
      handlingDays: method.handling,
      transitDays: method.transit,
    });
    return { methodId, estimate, products };
  }

  /**
   * Keep what the products cost at a supplier, so that the margins stay known once the store
   * ships them itself.
   *
   * @param supplierId The supplier.
   */
  async copyCosts(supplierId: string): Promise<void> {
    const store = await this.suppliers.own();
    const products = await this.supply.listSupplierProducts({ supplier_id: supplierId });
    await this.addProducts(
      store.id,
      products.map(({ variant_id, unit_cost, currency_code }) => ({
        variant_id,
        unit_cost: Number(unit_cost),
        currency_code,
      })),
    );
  }

  /**
   * Find the method of an order. One that the store does not offer stays out of the checkout.
   *
   * @param store The store, as a supplier.
   * @param code The code that the order kept.
   * @returns The id of the method.
   */
  private async methodOf(store: SupplierRecord, code: string): Promise<string> {
    const known = await this.supply.listSupplierShippingMethods({ supplier_code: code });
    const own = known.find(({ supplier_id }) => supplier_id === store.id);
    if (own) return own.id;
    const added = await this.supply.createSupplierShippingMethods({
      supplier_id: store.id,
      supplier_code: code,
      name: known[0]?.name ?? code,
      is_active: false,
    });
    return added.id;
  }

  /**
   * Find the products of an order. What they cost is not known until somebody says it.
   *
   * @param store The store, as a supplier.
   * @param order The order.
   * @returns The products, by variant.
   */
  private async productsOf(
    store: SupplierRecord,
    order: PaidOrder,
  ): Promise<OwnOrderParts["products"]> {
    const variantIds = [...new Set(order.items.map(({ variantId }) => variantId))];
    const added = await this.addProducts(
      store.id,
      variantIds.map((variant_id) => ({
        variant_id,
        unit_cost: 0,
        currency_code: order.currencyCode,
      })),
    );
    return new Map(added.map((product) => [product.variant_id, product]));
  }

  /**
   * Add the products that the store does not have yet as a supplier.
   *
   * @param storeId The store, as a supplier.
   * @param products The variants, with their costs.
   * @returns All of these products; those it already had keep their cost.
   */
  private async addProducts(
    storeId: string,
    products: { variant_id: string; unit_cost: number; currency_code: string }[],
  ) {
    const variantIds = products.map(({ variant_id }) => variant_id);
    const read = () =>
      this.supply.listSupplierProducts({ supplier_id: storeId, variant_id: variantIds });
    const known = await read();
    const found = new Set(known.map(({ variant_id }) => variant_id));
    const missing = products.filter(({ variant_id }) => !found.has(variant_id));
    if (missing.length === 0) return known;
    const { data } = await this.container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "variant",
      fields: ["id", "sku"],
      filters: { id: missing.map(({ variant_id }) => variant_id) },
    });
    const skus = new Map(data.map(({ id, sku }) => [id, sku]));
    await this.supply.createSupplierProducts(
      missing.map((product) => ({
        ...product,
        supplier_id: storeId,
        supplier_sku: skus.get(product.variant_id) ?? product.variant_id,
      })),
    );
    return read();
  }
}
