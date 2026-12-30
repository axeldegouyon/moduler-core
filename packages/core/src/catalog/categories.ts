import type { StoreConfig } from "@moduler/contracts";
import type { Addresses } from "../addresses/index.js";
import { type Changes, touch } from "../platform/changes.js";
import { type Db, isDuplicate } from "../platform/database.js";
import { conflict, invalid, notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { pathFromTitle } from "@moduler/contracts";
import { CATEGORIES } from "../tags/index.js";
import {
  type CatalogTexts,
  type CategoryText,
  readCategoryTexts,
  type TextInput,
  textOf,
} from "./texts.js";

/** What someone writes of a category. What is not given is kept. */
export interface CategoryInput {
  handle?: string;
  parent_id?: string | null;
  position?: number;
  is_published?: boolean;
  texts?: Record<string, TextInput<CategoryText>>;
}

/** The tree of the categories. */
export class Categories {
  /** @param deps The database, the texts and the addresses. */
  constructor(
    private readonly deps: {
      db: Db;
      changes: Changes;
      texts: CatalogTexts;
      addresses: Addresses;
      config: Pick<StoreConfig, "defaultLocale">;
    },
  ) {}

  /**
   * Create a category, or change one.
   *
   * @param id The category; null for a new one.
   * @param input What is written.
   * @param db A transaction, if there is one.
   * @returns Its id.
   */
  async save(id: string | null, input: CategoryInput, db?: Db): Promise<string> {
    const { changes, texts, config } = this.deps;
    const { texts: words, ...fields } = input;
    const values = Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined),
    ) as typeof fields;
    try {
      return await changes.run(async (transaction) => {
        if (id && input.parent_id) await this.#assertNoLoop(transaction, id, input.parent_id);
        const name = words?.[config.defaultLocale]?.name ?? Object.values(words ?? {})[0]?.name;
        const own = newId("cat");
        const row = id
          ? await transaction
              .updateTable("category")
              .set({ ...values, updated_at: new Date() })
              .where("id", "=", id)
              .where("deleted_at", "is", null)
              .returning(["id", "handle"])
              .executeTakeFirst()
          : await transaction
              .insertInto("category")
              .values({
                ...values,
                id: own,
                handle: values.handle ?? (pathFromTitle(name ?? "") || own.replace("_", "-")),
              })
              .returning(["id", "handle"])
              .executeTakeFirstOrThrow();
        if (!row) throw notFound("Unknown category");
        if (words || !id) await texts.save(transaction, "CATEGORY", row, words ?? {});
        touch(transaction, CATEGORIES);
        return row.id;
      }, db);
    } catch (error) {
      if (isDuplicate(error)) throw conflict("Another category has this handle");
      throw error;
    }
  }

  /**
   * Delete a category. Its products stay.
   *
   * @param id The category.
   */
  async remove(id: string): Promise<void> {
    const { changes, addresses } = this.deps;
    await changes.run(async (db) => {
      const child = await db
        .selectFrom("category")
        .select("id")
        .where("parent_id", "=", id)
        .where("deleted_at", "is", null)
        .executeTakeFirst();
      if (child) throw notAllowed("Move or delete the categories inside it first");
      const now = new Date();
      const { numUpdatedRows } = await db
        .updateTable("category")
        .set({ deleted_at: now, updated_at: now })
        .where("id", "=", id)
        .where("deleted_at", "is", null)
        .executeTakeFirst();
      if (!numUpdatedRows) throw notFound("Unknown category");
      const left = await db
        .deleteFrom("category_text")
        .where("category_id", "=", id)
        .returning(["locale", "path"])
        .execute();
      await addresses.remember(db, "CATEGORY", id, left);
      await db.deleteFrom("product_category").where("category_id", "=", id).execute();
      touch(db, CATEGORIES);
    });
  }

  /** @returns Every category, in the order of the shop, with its words and the number of its products. */
  async list() {
    const { db, config } = this.deps;
    const [rows, texts] = await Promise.all([
      db
        .selectFrom("category")
        .select(["id", "handle", "parent_id", "position", "is_published"])
        .select((row) =>
          row
            .selectFrom("product_category")
            .innerJoin("product", "product.id", "product_category.product_id")
            .select((all) => all.fn.countAll<number>().as("count"))
            .whereRef("category_id", "=", "category.id")
            .where("product.deleted_at", "is", null)
            .as("products"),
        )
        .where("deleted_at", "is", null)
        .orderBy("position")
        .orderBy("handle")
        .execute(),
      readCategoryTexts(db),
    ]);
    return rows.map((row) => {
      const own = texts.get(row.id) ?? {};
      return {
        ...row,
        products: row.products ?? 0,
        name: textOf(own, "name", config.defaultLocale, config.defaultLocale) ?? row.handle,
        texts: own,
      };
    });
  }

  /** @param db The transaction. @param id A category. @param parentId Where it goes. */
  async #assertNoLoop(db: Db, id: string, parentId: string): Promise<void> {
    const rows = await db.selectFrom("category").select(["id", "parent_id"]).execute();
    const parents = new Map(rows.map((row) => [row.id, row.parent_id]));
    for (let one: string | null | undefined = parentId; one; one = parents.get(one)) {
      if (one === id) throw invalid("A category cannot be inside itself");
    }
  }
}
