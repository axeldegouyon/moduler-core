import {
  batchInventoryItemLevelsWorkflow,
  createAndLinkProductOptionsToProductWorkflow,
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  createProductVariantsWorkflow,
  updateProductCategoriesWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows";
import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  ProductStatus,
} from "@medusajs/framework/utils";
import {
  type FileCategory,
  type FileProduct,
  type StoreFileOf,
  SUBSCRIPTION_INTERVALS_KEY,
} from "@moduler/config";
import type { CatalogPictures, UploadedPictures } from "./catalog-pictures";
import { CatalogTranslations } from "./catalog-translations";
import { PRODUCT_INFO_MODULE } from "../../modules/product-info";
import type ProductInfoModuleService from "../../modules/product-info/service";
import { assertLeavesNotice } from "../../modules/subscriptions/domain/intervals";
import { SUPPLY_MODULE } from "../../modules/supply";
import type SupplyModuleService from "../../modules/supply/service";
import type { Addresses } from "../addresses/addresses";

/** Stock given to a variant whose supplier reports none. */
export const UNLIMITED_STOCK = 1_000_000;

type FileVariant = FileProduct["variants"][number];

interface Targets {
  salesChannelId: string;
  locationId: string;
  shippingProfileId: string;
  supplierId: string;
  /** The languages of the store, and the one its catalog is written in. */
  locales: readonly string[];
  defaultLocale: string;
  /** How long before a charge a subscriber is told, in days. */
  noticeDays: number;
}

export interface Count {
  created: number;
  updated: number;
}

export interface KnownProduct {
  id: string;
  handle: string;
  metadata: { catalog_pictures?: UploadedPictures } | null;
  options: { id: string; title: string; values: { id: string; value: string }[] }[];
  variants: {
    id: string;
    sku: string;
    title: string;
    inventory_items: { inventory_item_id: string; required_quantity: number }[];
  }[];
}

/**
 * Loads the products or the categories of a file. They are matched by handle, and the variants by
 * SKU.
 */
export class CatalogImport {
  /**
   * @param container Medusa's container.
   * @param targets Where the catalog goes.
   * @param pictures Uploads the pictures.
   * @param addresses Gives their addresses to the products and the categories.
   * @param leftOut Receives what the store cannot take, and why.
   */
  constructor(
    private readonly container: MedusaContainer,
    private readonly targets: Targets,
    private readonly pictures: Pick<CatalogPictures, "publish">,
    private readonly addresses: Pick<Addresses, "save" | "complete">,
    private readonly leftOut: string[],
  ) {}

  /**
   * Import products. Running it again with the same content changes nothing. A category that the
   * store does not have is left out of its products.
   *
   * @param file The products, with what they share.
   * @returns How many products were created and updated.
   * @throws {MedusaError} If the store refuses a product; the message names it.
   */
  async products(file: StoreFileOf<"product">): Promise<Count> {
    for (const { subscriptionIntervalsDays } of file.products) {
      assertLeavesNotice(subscriptionIntervalsDays, this.targets.noticeDays);
    }
    const translations = new CatalogTranslations(this.container, this.targets, file.words);
    const categories = await this.categoriesOf(file.products);
    const weights = new Map(
      file.products.flatMap((product) =>
        product.variants.map((variant) => [variant.sku, variant.weightG ?? 0] as const),
      ),
    );
    const report: Count = { created: 0, updated: 0 };
    const isBundle = (product: FileProduct) =>
      product.variants.some((variant) => variant.components.length > 0);
    // Bundles come last, because they reserve the stock of their components.
    for (const bundles of [false, true]) {
      for (const product of file.products.filter((entry) => isBundle(entry) === bundles)) {
        try {
          report[await this.importProduct(product, categories, weights, translations)] += 1;
        } catch (error) {
          // A workflow gives a copy of the error, which has lost its class.
          if (!MedusaError.isMedusaError(error)) throw error;
          const message = `The product "${product.handle}": ${error.message}`;
          throw new MedusaError(error.type, message);
        }
      }
    }
    return report;
  }

  /** @returns The id of each category that these products name and that the store has, by handle. */
  private async categoriesOf(products: readonly FileProduct[]): Promise<Map<string, string>> {
    const wanted = products.flatMap((product) => product.categories);
    const known = await this.knownCategories([...new Set(wanted)]);
    for (const handle of new Set(wanted.filter((one) => !known.has(one)))) {
      const count = wanted.filter((one) => one === handle).length;
      this.leftOut.push(
        `The store has no category "${handle}": products that come without it: ${count}`,
      );
    }
    return new Map([...known].map(([handle, { id }]) => [handle, id]));
  }

  /** @param handles Handles. @returns The categories of the store that have them. */
  private async knownCategories(handles: string[]) {
    const { data } = await this.query().graph({
      entity: "product_category",
      fields: ["id", "handle", "is_active"],
      filters: { handle: handles },
    });
    return new Map(data.map(({ id, handle, is_active }) => [handle, { id, is_active }]));
  }

  /**
   * Create or update categories. One whose parent is nowhere goes to the first level.
   *
   * @param categories The categories, in any order.
   * @returns How many categories were created and updated.
   * @throws {MedusaError} If some of them are each other's parents, or the store refuses one.
   */
  async categories(categories: readonly FileCategory[]): Promise<Count> {
    const report: Count = { created: 0, updated: 0 };
    if (categories.length === 0) return report;
    const handles = categories.map(({ handle }) => handle);
    const parents = categories.flatMap(({ parent }) => parent ?? []);
    const known = await this.knownCategories([...new Set([...handles, ...parents])]);
    const isActive = (handle: string) => known.get(handle)?.is_active === true;
    const ids = new Map([...known].map(([handle, { id }]) => [handle, id]));
    const done = new Set([...ids.keys()].filter((handle) => !handles.includes(handle)));
    const pending = categories.map((category) => {
      const { handle, parent } = category;
      if (!parent || done.has(parent) || handles.includes(parent)) return category;
      this.leftOut.push(`The category "${handle}" comes without its parent "${parent}"`);
      return { ...category, parent: undefined };
    });
    while (pending.length > 0) {
      const index = pending.findIndex(({ parent }) => !parent || done.has(parent));
      if (index < 0) {
        const names = pending.map(({ handle }) => handle).join(", ");
        const message = `These categories are each other's parents: ${names}`;
        throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
      }
      const [{ handle, name, description, parent, published }] = pending.splice(index, 1);
      const values = {
        name,
        description,
        // A new one is shown last, or its addresses would be made without its translations.
        is_active: published && isActive(handle),
        parent_category_id: parent ? ids.get(parent)! : null,
      };
      const id = ids.get(handle);
      if (id) {
        await updateProductCategoriesWorkflow(this.container).run({
          input: { selector: { id }, update: values },
        });
      } else {
        const { result } = await createProductCategoriesWorkflow(this.container).run({
          input: { product_categories: [{ handle, ...values }] },
        });
        ids.set(handle, result[0].id);
      }
      report[id ? "updated" : "created"] += 1;
      done.add(handle);
    }
    const translations = new CatalogTranslations(this.container, this.targets, {});
    await translations.saveCategories(categories, ids);
    for (const { handle, seo } of categories) {
      await this.importSeo("CATEGORY", ids.get(handle)!, seo);
    }
    const hidden = categories.filter(({ handle, published }) => published && !isActive(handle));
    if (hidden.length > 0) {
      await updateProductCategoriesWorkflow(this.container).run({
        input: {
          selector: { id: hidden.map(({ handle }) => ids.get(handle)!) },
          update: { is_active: true },
        },
      });
    }
    await this.addresses.complete(
      "CATEGORY",
      handles.map((handle) => ids.get(handle)!),
    );
    return report;
  }

  /**
   * Create or update one product, publishing it last so that every check applies.
   *
   * @param product The product.
   * @param categories The category ids.
   * @param weights The weight of each SKU.
   * @param translations Saves its texts in the other languages.
   * @returns What was done.
   */
  private async importProduct(
    product: FileProduct,
    categories: Map<string, string>,
    weights: Map<string, number>,
    translations: CatalogTranslations,
  ): Promise<keyof Count> {
    const existing = await this.findProduct(product.handle);
    const skuToItem = await this.componentItems(product);
    const { urls, uploaded } = await this.pictures.publish(
      product.images,
      existing?.metadata?.catalog_pictures,
    );
    const values = {
      title: product.title,
      subtitle: product.subtitle ?? "",
      description: product.description,
      images: urls.map((url) => ({ url })),
      thumbnail: urls[0],
      category_ids: product.categories.flatMap((handle) => categories.get(handle) ?? []),
      sales_channels: [{ id: this.targets.salesChannelId }],
      shipping_profile_id: this.targets.shippingProfileId,
      metadata: {
        attributes: product.attributes,
        attribute_translations: Object.fromEntries(
          Object.entries(product.translations).map(([locale, texts]) => [locale, texts.attributes]),
        ),
        [SUBSCRIPTION_INTERVALS_KEY]: product.subscriptionIntervalsDays,
        catalog_pictures: uploaded,
      },
    };
    const variants = product.variants.map((variant) => {
      const known = existing?.variants.find((candidate) => candidate.sku === variant.sku);
      return {
        ...(known && { id: known.id }),
        sku: variant.sku,
        title: variant.title,
        manage_inventory: true,
        weight:
          variant.weightG ??
          variant.components.reduce(
            (sum, component) => sum + (weights.get(component.sku) ?? 0) * component.quantity,
            0,
          ),
        options: optionsOf(variant),
        prices: pricesOf(variant),
        ...(!known &&
          variant.components.length > 0 && {
            inventory_items: variant.components.map((component) => ({
              inventory_item_id: skuToItem.get(component.sku)!,
              required_quantity: component.quantity,
            })),
          }),
      };
    });

    if (existing) {
      const option_ids = await this.importOptions(product, existing);
      const kept = variants.filter((variant) => "id" in variant);
      await updateProductsWorkflow(this.container).run({
        input: { products: [{ id: existing.id, ...values, option_ids, variants: kept }] },
      });
      // Only the creation of a variant gives it an item to count in the stock.
      const product_variants = variants
        .filter((variant) => !("id" in variant))
        .map((variant) => ({ ...variant, product_id: existing.id }));
      if (product_variants.length > 0) {
        await createProductVariantsWorkflow(this.container).run({ input: { product_variants } });
      }
    } else {
      await createProductsWorkflow(this.container).run({
        input: {
          products: [
            {
              handle: product.handle,
              status: ProductStatus.DRAFT,
              ...values,
              options: optionsOfProduct(product),
              variants,
            },
          ],
        },
      });
    }
    const saved = (await this.findProduct(product.handle))!;
    await this.importStock(product, saved);
    await this.importSupplierProducts(product, saved);
    await this.importProductInfo(product, saved.id);
    await translations.saveProduct(product, saved);
    await this.importSeo("PRODUCT", saved.id, product.seo);
    await updateProductsWorkflow(this.container).run({
      input: {
        products: [
          {
            id: saved.id,
            status: product.published ? ProductStatus.PUBLISHED : ProductStatus.DRAFT,
          },
        ],
      },
    });
    await this.addresses.complete("PRODUCT", [saved.id]);
    return existing ? "updated" : "created";
  }

  /**
   * Give a product that exists already the options and values of its new variants. Medusa refuses
   * a variant whose values it does not know.
   *
   * @param product The product of the file.
   * @param existing The product in Medusa.
   * @returns The options the product keeps.
   */
  private async importOptions(product: FileProduct, existing: KnownProduct): Promise<string[]> {
    const wanted = optionsOfProduct(product);
    const known = new Map(existing.options.map((option) => [option.title, option]));
    const add = wanted
      .filter(({ title }) => !known.has(title))
      .map((option) => ({ ...option, is_exclusive: true }));
    const update = wanted.flatMap(({ title, values }) => {
      const option = known.get(title);
      const missing = values.filter((value) => !option?.values.some((one) => one.value === value));
      return option && missing.length > 0
        ? [{ product_option_id: option.id, add: missing.map((value) => ({ value })) }]
        : [];
    });
    if (add.length > 0 || update.length > 0) {
      await createAndLinkProductOptionsToProductWorkflow(this.container).run({
        input: { product_id: existing.id, add, update },
      });
    }
    const titles = new Set(wanted.map(({ title }) => title));
    const { options } = add.length > 0 ? (await this.findProduct(product.handle))! : existing;
    return options.filter(({ title }) => titles.has(title)).map(({ id }) => id);
  }

  /**
   * Set the first stock of new variants, also those added to a product that exists already. The
   * supplier sync owns it afterwards.
   *
   * @param product The product of the file.
   * @param saved The product in Medusa.
   */
  private async importStock(product: FileProduct, saved: KnownProduct) {
    const location_id = this.targets.locationId;
    const stock = new Map(
      product.variants
        .filter((variant) => variant.components.length === 0)
        .flatMap((variant) => {
          const item = saved.variants.find(({ sku }) => sku === variant.sku)?.inventory_items[0];
          return item ? [[item.inventory_item_id, variant.stock ?? UNLIMITED_STOCK] as const] : [];
        }),
    );
    if (stock.size === 0) return;
    const known = await this.container
      .resolve(Modules.INVENTORY)
      .listInventoryLevels({ inventory_item_id: [...stock.keys()], location_id });
    for (const { inventory_item_id } of known) stock.delete(inventory_item_id);
    const levels = [...stock].map(([inventory_item_id, stocked_quantity]) => ({
      inventory_item_id,
      location_id,
      stocked_quantity,
    }));
    if (levels.length === 0) return;
    await batchInventoryItemLevelsWorkflow(this.container).run({
      input: { create: levels, update: [], delete: [] },
    });
  }

  /**
   * Map the variants to the supplier's SKUs. A cost the supplier synced is kept.
   *
   * @param product The product of the file.
   * @param saved The product in Medusa.
   */
  private async importSupplierProducts(product: FileProduct, saved: KnownProduct) {
    const supply = this.container.resolve<SupplyModuleService>(SUPPLY_MODULE);
    const known = await supply.listSupplierProducts({
      supplier_id: this.targets.supplierId,
      variant_id: saved.variants.map((variant) => variant.id),
    });
    for (const { sku, supplier, stock } of product.variants) {
      if (!supplier) continue;
      const variantId = saved.variants.find((variant) => variant.sku === sku)!.id;
      const mapped = known.find((candidate) => candidate.variant_id === variantId);
      if (!mapped) {
        await supply.createSupplierProducts({
          supplier_id: this.targets.supplierId,
          variant_id: variantId,
          supplier_sku: supplier.sku,
          unit_cost: supplier.unitCost,
          currency_code: supplier.currency,
          stock_qty: stock ?? null,
        });
      } else if (mapped.supplier_sku !== supplier.sku) {
        await supply.updateSupplierProducts({ id: mapped.id, supplier_sku: supplier.sku });
      }
    }
  }

  /**
   * Save the safety information and the claims. Claims wait for an operator's approval.
   *
   * @param product The product of the file.
   * @param productId The product in Medusa.
   */
  private async importProductInfo(product: FileProduct, productId: string) {
    const info = this.container.resolve<ProductInfoModuleService>(PRODUCT_INFO_MODULE);
    const { safety } = product;
    if (safety) {
      await info.saveSafetyInfo(
        productId,
        {
          manufacturer_name: safety.manufacturerName,
          manufacturer_address: safety.manufacturerAddress,
          manufacturer_country: safety.manufacturerCountry,
          responsible_person_name: safety.responsiblePersonName ?? null,
          responsible_person_address: safety.responsiblePersonAddress ?? null,
          product_identifier: safety.identifier,
          warnings: safety.warnings,
        },
        "import",
        this.targets.locales,
      );
    }
    const known = await info.listApprovedClaims({ product_id: productId });
    const missing = product.claims.filter(
      (claim) => !known.some((row) => row.locale === claim.locale && row.claim_text === claim.text),
    );
    if (missing.length > 0) {
      await info.createApprovedClaims(
        missing.map((claim) => ({
          product_id: productId,
          locale: claim.locale,
          claim_text: claim.text,
          evidence_ref: claim.evidence ?? null,
        })),
      );
    }
  }

  /** Save the addresses and what search engines show, in the languages that the store has. */
  private async importSeo(
    kind: "PRODUCT" | "CATEGORY",
    id: string,
    seo: FileProduct["seo"],
  ): Promise<void> {
    if (!seo) return;
    const texts = Object.fromEntries(
      Object.entries(seo)
        .filter(([locale]) => this.targets.locales.includes(locale))
        .map(([locale, { path = null, title = null, description = null }]) => [
          locale,
          { path, seo_title: title, seo_description: description },
        ]),
    );
    await this.addresses.save(kind, id, texts);
  }

  /**
   * Find the stock item of each component of a product.
   *
   * @param product The product of the file.
   * @returns The inventory item ids, by SKU.
   */
  private async componentItems(product: FileProduct): Promise<Map<string, string>> {
    const skus = product.variants.flatMap(({ components }) => components.map(({ sku }) => sku));
    if (skus.length === 0) return new Map();
    const { data } = await this.query().graph({
      entity: "variant",
      fields: ["sku", "inventory_items.inventory_item_id"],
      filters: { sku: skus },
    });
    return new Map(
      (data as unknown as KnownProduct["variants"]).map((variant) => [
        variant.sku,
        variant.inventory_items[0].inventory_item_id,
      ]),
    );
  }

  /**
   * Find a product.
   *
   * @param handle Its handle.
   * @returns The product, or undefined.
   */
  private async findProduct(handle: string): Promise<KnownProduct | undefined> {
    const { data } = await this.query().graph({
      entity: "product",
      fields: [
        "id",
        "handle",
        "metadata",
        "variants.id",
        "variants.sku",
        "variants.title",
        "options.id",
        "options.title",
        "options.values.id",
        "options.values.value",
        "variants.inventory_items.inventory_item_id",
        "variants.inventory_items.required_quantity",
      ],
      filters: { handle },
    });
    return (data as unknown as KnownProduct[])[0];
  }

  /** @returns Medusa's query engine. */
  private query() {
    return this.container.resolve(ContainerRegistrationKeys.QUERY);
  }
}

/** Option given to a product that has none, because Medusa requires one. */
export const DEFAULT_OPTION = "Default";

/** @param variant A variant of a file. @returns Its option values. */
function optionsOf(variant: FileVariant): Record<string, string> {
  return Object.keys(variant.options).length > 0
    ? variant.options
    : { [DEFAULT_OPTION]: variant.title };
}

/** @param product A product of a file. @returns Its options with every value used. */
function optionsOfProduct(product: FileProduct): { title: string; values: string[] }[] {
  const values = new Map<string, Set<string>>();
  for (const variant of product.variants) {
    for (const [title, value] of Object.entries(optionsOf(variant))) {
      values.set(title, (values.get(title) ?? new Set()).add(value));
    }
  }
  return [...values].map(([title, set]) => ({ title, values: [...set] }));
}

/** @param variant A variant of a file. @returns Its base prices and quantity tiers. */
function pricesOf(variant: FileVariant) {
  const tiers = [...variant.tiers].sort((a, b) => a.from - b.from);
  return [
    ...Object.entries(variant.prices).map(([currency_code, amount]) => ({ currency_code, amount })),
    ...tiers.flatMap((tier, index) =>
      Object.entries(tier.prices).map(([currency_code, amount]) => ({
        currency_code,
        amount,
        min_quantity: tier.from,
        ...(tiers[index + 1] && { max_quantity: tiers[index + 1].from - 1 }),
      })),
    ),
  ];
}
