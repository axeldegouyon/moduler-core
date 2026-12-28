import {
  deleteProductCategoriesWorkflow,
  deleteProductsWorkflow,
  updateProductCategoriesWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, ProductStatus } from "@medusajs/framework/utils";
import { partsOfPage } from "@moduler/config";
import type PagesModuleService from "../../modules/pages/service";
import type { Addresses } from "../addresses/addresses";
import type { StorefrontCache } from "../store/storefront-cache";
import type { Subscriptions } from "../subscriptions/subscriptions";

interface ProductRow {
  id: string;
  handle: string;
  title: string;
  status: string;
}

interface CategoryRow {
  id: string;
  handle: string;
  name: string;
  is_active: boolean;
  parent_category_id: string | null;
}

interface Dependencies {
  container: MedusaContainer;
  subscriptions: Pick<Subscriptions, "subscribersOf">;
  pages: Pick<PagesModuleService, "listPages">;
  addresses: Pick<Addresses, "forget">;
  storefrontCache: Pick<StorefrontCache, "expireCatalog">;
}

/** Turns products on and off and removes products and categories, for the commands of a server. */
export class CatalogDesk {
  /** @param deps The services it relies on. */
  constructor(private readonly deps: Dependencies) {}

  /** @returns Every product, by handle. */
  products(): Promise<ProductRow[]> {
    return this.read<ProductRow>("product", ["id", "handle", "title", "status"]);
  }

  /** @returns Every category, by handle. */
  categories(): Promise<CategoryRow[]> {
    const fields = ["id", "handle", "name", "is_active", "parent_category_id"];
    return this.read<CategoryRow>("product_category", fields);
  }

  /**
   * Publish a product, or turn it back into a draft.
   *
   * @param name Its id or its handle.
   * @param isOn Whether visitors see it.
   * @returns What was done, one line each.
   * @throws {MedusaError} If it is unknown, or cannot be published as it is.
   */
  async turnProduct(name: string, isOn: boolean): Promise<string[]> {
    const { id, handle } = await this.product(name);
    const status = isOn ? ProductStatus.PUBLISHED : ProductStatus.DRAFT;
    await updateProductsWorkflow(this.deps.container).run({
      input: { products: [{ id, status }] },
    });
    // A command ends before the events of its changes are handled.
    await this.deps.storefrontCache.expireCatalog();
    const line = `The product "${handle}" is ${isOn ? "published" : "a draft"}`;
    return isOn ? [line] : [line, ...(await this.aboutSubscribers(id))];
  }

  /**
   * Remove a product. Its orders keep what they say of it.
   *
   * @param name Its id or its handle.
   * @returns What was done, one line each.
   * @throws {MedusaError} If it is unknown.
   */
  async removeProduct(name: string): Promise<string[]> {
    const { container, addresses, storefrontCache } = this.deps;
    const { id, handle } = await this.product(name);
    const subscribers = await this.aboutSubscribers(id);
    await deleteProductsWorkflow(container).run({ input: { ids: [id] } });
    await addresses.forget("PRODUCT", [id]);
    await storefrontCache.expireCatalog();
    return [`The product "${handle}" is removed`, ...subscribers];
  }

  /**
   * Remove a category. Its products keep their others, and what is under it goes one level up.
   *
   * @param name Its id or its handle.
   * @returns What was done, one line each, with the pages that still show it.
   * @throws {MedusaError} If it is unknown.
   */
  async removeCategory(name: string): Promise<string[]> {
    const { container, addresses, storefrontCache } = this.deps;
    const all = await this.categories();
    const found = find(all, name, "category");
    const { id, handle, parent_category_id } = found;
    const children = all.filter((row) => row.parent_category_id === id);
    // One by one: each one gets its place among those of the level above.
    for (const child of children) {
      await updateProductCategoriesWorkflow(container).run({
        input: { selector: { id: child.id }, update: { parent_category_id } },
      });
    }
    await deleteProductCategoriesWorkflow(container).run({ input: [id] });
    await addresses.forget("CATEGORY", [id]);
    await storefrontCache.expireCatalog();
    const moved = children.map((child) => `"${child.handle}"`).join(", ");
    const pages = await this.pagesWith(handle);
    return [
      `The category "${handle}" is removed`,
      ...(moved ? [`One level up now: ${moved}`] : []),
      ...pages.map((title) => `The page "${title}" shows this category: change its text`),
    ];
  }

  /** @param handle A category. @returns The titles of the pages that show its products. */
  private async pagesWith(handle: string): Promise<string[]> {
    const pages = await this.deps.pages.listPages({}, { relations: ["texts"] });
    return pages.flatMap(({ texts }) => {
      const shows = texts.find(({ content }) =>
        partsOfPage(content).some((part) => "category" in part && part.category === handle),
      );
      return shows ? [shows.title] : [];
    });
  }

  /** @param id A product. @returns What happens to its subscriptions, if it has some. */
  private async aboutSubscribers(id: string): Promise<string[]> {
    const count = await this.deps.subscriptions.subscribersOf(id);
    if (count === 0) return [];
    return [`Subscriptions to it: ${count}. They end tonight without a charge, with an email`];
  }

  private async product(name: string): Promise<ProductRow> {
    return find(await this.products(), name, "product");
  }

  private async read<Row extends { handle: string }>(entity: string, fields: string[]) {
    const { data } = await this.deps.container
      .resolve(ContainerRegistrationKeys.QUERY)
      .graph({ entity, fields } as never);
    return (data as Row[]).sort((a, b) => (a.handle < b.handle ? -1 : 1));
  }
}

/** @returns The row with this id or this handle. @throws {MedusaError} If there is none. */
function find<Row extends { id: string; handle: string }>(
  rows: readonly Row[],
  name: string,
  kind: string,
): Row {
  const found = rows.find(({ id, handle }) => id === name || handle === name);
  if (found) return found;
  throw new MedusaError(MedusaError.Types.NOT_FOUND, `The store has no ${kind} "${name}"`);
}
