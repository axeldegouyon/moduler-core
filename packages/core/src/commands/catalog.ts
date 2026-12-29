import { partsOfPage } from "@moduler/config";
import type { Features } from "../features.js";
import type { Db } from "../platform/database.js";
import { notFound } from "../platform/errors.js";

/** Who the logs name for what a command of the server does. */
export const COMMAND = "command";

/** Turns products on and off, and removes products and categories, for the commands of a server. */
export class CatalogCommands {
  /** @param db The database. @param features The services. */
  constructor(
    private readonly db: Db,
    private readonly features: Features,
  ) {}

  /** @returns Every product, by handle. */
  async products() {
    const { defaultLocale } = this.features.config;
    const rows = await this.db
      .selectFrom("product")
      .leftJoin("product_text as text", (join) =>
        join.onRef("text.product_id", "=", "product.id").on("text.locale", "=", defaultLocale),
      )
      .select(["product.id", "handle", "status", "text.title"])
      .where("deleted_at", "is", null)
      .orderBy("handle")
      .execute();
    return rows.map((row) => ({ ...row, title: row.title ?? row.handle }));
  }

  /**
   * Publish a product, or turn it back into a draft.
   *
   * @param name Its id or its handle.
   * @param isOn Whether visitors see it.
   * @returns What was done, one line each.
   * @throws {StoreError} If it is unknown, or cannot be published as it is.
   */
  async turnProduct(name: string, isOn: boolean): Promise<string[]> {
    const { id, handle } = await this.#product(name);
    await this.features.products.save(id, { status: isOn ? "PUBLISHED" : "DRAFT" }, COMMAND);
    const line = `The product "${handle}" is ${isOn ? "published" : "a draft"}`;
    return isOn ? [line] : [line, ...(await this.#aboutSubscribers(id))];
  }

  /**
   * Remove a product. Its orders keep what they say of it.
   *
   * @param name Its id or its handle.
   * @returns What was done, one line each.
   */
  async removeProduct(name: string): Promise<string[]> {
    const { id, handle } = await this.#product(name);
    const subscribers = await this.#aboutSubscribers(id);
    await this.features.products.remove(id);
    return [`The product "${handle}" is removed`, ...subscribers];
  }

  /**
   * Remove a category. Its products keep their others, and what is under it goes one level up.
   *
   * @param name Its id or its handle.
   * @returns What was done, one line each, with the pages that still show it.
   */
  async removeCategory(name: string): Promise<string[]> {
    const { categories } = this.features;
    const all = await categories.list();
    const { id, handle, parent_id } = find(all, name, "category");
    const children = all.filter((row) => row.parent_id === id);
    for (const child of children) await categories.save(child.id, { parent_id });
    await categories.remove(id);
    const moved = children.map((child) => `"${child.handle}"`).join(", ");
    return [
      `The category "${handle}" is removed`,
      ...(moved ? [`One level up now: ${moved}`] : []),
      ...(await this.#pagesWith(handle)).map(
        (title) => `The page "${title}" shows this category: change its text`,
      ),
    ];
  }

  /** @param handle A category. @returns The titles of the pages that show its products. */
  async #pagesWith(handle: string): Promise<string[]> {
    return (await this.features.pages.all()).flatMap(({ texts }) => {
      const shows = texts.find(({ content }) =>
        partsOfPage(content).some((part) => "category" in part && part.category === handle),
      );
      return shows ? [shows.title] : [];
    });
  }

  /** @param id A product. @returns What happens to its subscriptions, if it has some. */
  async #aboutSubscribers(id: string): Promise<string[]> {
    const count = await this.features.subscriptions.subscribersOf(id);
    if (count === 0) return [];
    return [`Subscriptions to it: ${count}. They end tonight without a charge, with an email`];
  }

  /** @param name An id or a handle. @returns The product. */
  async #product(name: string) {
    return find(await this.products(), name, "product");
  }
}

/** @returns The row with this id or this handle. @throws {StoreError} If there is none. */
function find<Row extends { id: string; handle: string }>(
  rows: readonly Row[],
  name: string,
  kind: string,
): Row {
  const found = rows.find(({ id, handle }) => id === name || handle === name);
  if (!found) throw notFound(`The store has no ${kind} "${name}"`);
  return found;
}
