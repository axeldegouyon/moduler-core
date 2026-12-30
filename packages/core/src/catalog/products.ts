import { pathFromTitle, type StoreConfig } from "@moduler/contracts";
import { type Selectable, sql } from "kysely";
import type { Addresses } from "../addresses/index.js";
import type { Hooks, Kinds } from "../kernel/index.js";
import type { PriceInput, Prices } from "../prices/index.js";
import { type Changes, touch } from "../platform/changes.js";
import { anyOf, type Db, isDuplicate, json } from "../platform/database.js";
import { conflict, invalid, notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { assertPublishable, readSafety, type SafetyInput, saveSafety } from "./safety.js";
import type { ProductTable } from "./tables.js";
import { LISTS, touchProducts } from "../tags/index.js";
import {
  type CatalogTexts,
  type ProductText,
  readProductTexts,
  type TextInput,
  textOf,
} from "./texts.js";

const DAY_MS = 86_400_000;
/** What sold in the last months tells what sells. */
const SOLD_DAYS = 90;

/** What someone chooses, such as a size. */
export interface OptionInput {
  title: string;
  /** By language. */
  translations?: Record<string, string>;
  values: { value: string; translations?: Record<string, string> }[];
}

/** What is sold. */
export interface VariantInput {
  /** The one to change; a new one without it. */
  id?: string;
  sku: string | null;
  /** By default, the choices that make it. */
  title?: string;
  translations?: Record<string, string>;
  /** The choice for each option, by title. */
  options: Record<string, string>;
  /** Not given: those that it has are kept. */
  prices?: PriceInput[];
  /** What a bundle holds; not given: what it holds is kept. */
  components?: { variant_id: string; quantity: number }[];
  /** What each module keeps about it, by its name. */
  modules?: Record<string, unknown>;
}

/** What someone writes of a product. What is not given is kept. */
export interface ProductInput {
  handle?: string;
  /** The module that sells it, for a new product; the first one of the store by default. */
  kind?: string;
  status?: ProductRecord["status"];
  vat_class?: ProductRecord["vat_class"];
  texts?: Record<string, TextInput<ProductText>>;
  /** The first one stands for the product. */
  media_ids?: string[];
  category_ids?: string[];
  options?: OptionInput[];
  /** Every variant: one that is missing is deleted. */
  variants?: VariantInput[];
  safety?: SafetyInput;
  /** What each module keeps about it, by its name. */
  modules?: Record<string, unknown>;
}

interface Dependencies {
  db: Db;
  changes: Changes;
  addresses: Addresses;
  texts: CatalogTexts;
  prices: Prices;
  kinds: Kinds;
  hooks: Pick<Hooks, "call" | "has" | "isOn">;
  config: Pick<StoreConfig, "locales" | "defaultLocale">;
}

/** The products, as the operators change them. */
export class Products {
  /** @param deps What a product is made of. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Create a product, or change one.
   *
   * @param id The product; null for a new one.
   * @param input What is written.
   * @param operatorId Who does it.
   * @param options A transaction, if there is one, and whether it comes from a file.
   * @returns Its id.
   * @throws {StoreError} If something cannot be, or is missing for a product that is published.
   */
  async save(
    id: string | null,
    input: ProductInput,
    operatorId: string,
    { db, isImport = false }: { db?: Db; isImport?: boolean } = {},
  ): Promise<string> {
    const { changes, texts, prices, kinds, hooks, config } = this.deps;
    this.#check(input);
    try {
      return await changes.run(async (transaction) => {
        const product = await this.#write(transaction, id, input);
        if (input.texts || !id) {
          await texts.save(transaction, "PRODUCT", product, input.texts ?? {});
        }
        if (input.media_ids) await this.#savePictures(transaction, product.id, input.media_ids);
        if (input.category_ids) await this.#classify(transaction, product.id, input.category_ids);
        if (input.options) await this.#saveOptions(transaction, product.id, input.options);
        const saved = input.variants
          ? await this.#saveVariants(transaction, product.id, input.variants)
          : [];
        if (input.safety) {
          await saveSafety(transaction, product.id, input.safety, operatorId, config.locales);
        }
        await hooks.call("product.saved", transaction, {
          ...{ id: product.id, kind: product.kind, isImport, modules: input.modules ?? {} },
          variants: saved.map(({ id: variantId, components = [], modules = {} }) => ({
            ...{ id: variantId, isBundle: components.length > 0, modules },
          })),
        });
        if (product.status === "PUBLISHED") {
          const own = (await readProductTexts(transaction, [product.id])).get(product.id) ?? {};
          const title = textOf(own, "title", config.defaultLocale, config.defaultLocale);
          if (!title) throw invalid(`${product.handle} cannot be published without a title`);
          await assertPublishable(
            transaction,
            { id: product.id, kind: product.kind, title },
            {
              locales: config.locales,
              kinds,
            },
          );
        }
        await prices.record(transaction, await variantsOf(transaction, product.id));
        await touchProducts(transaction, [product.id]);
        return product.id;
      }, db);
    } catch (error) {
      if (!isDuplicate(error)) throw error;
      const { constraint } = error as { constraint?: string };
      if (constraint === "variant_sku_idx") throw conflict("Another variant has this SKU");
      if (constraint === "product_handle_idx") throw conflict("Another product has this handle");
      throw error;
    }
  }

  /**
   * Delete a product. Its orders still name it, and so may the modules.
   *
   * @param id The product.
   */
  async remove(id: string): Promise<void> {
    const { changes, addresses } = this.deps;
    await changes.run(async (db) => {
      const inBundle = await db
        .selectFrom("variant_component as held")
        .innerJoin("variant as part", "part.id", "held.component_id")
        .innerJoin("variant as bundle", "bundle.id", "held.variant_id")
        .select(["bundle.sku", "bundle.title"])
        .where("part.product_id", "=", id)
        .where("bundle.product_id", "<>", id)
        .where("bundle.deleted_at", "is", null)
        .executeTakeFirst();
      if (inBundle) throw notAllowed(`The bundle ${inBundle.sku ?? inBundle.title} holds it`);
      await touchProducts(db, [id]);
      const now = new Date();
      const { numUpdatedRows } = await db
        .updateTable("product")
        .set({ deleted_at: now, updated_at: now })
        .where("id", "=", id)
        .where("deleted_at", "is", null)
        .executeTakeFirst();
      if (!numUpdatedRows) throw notFound("Unknown product");
      await db
        .updateTable("variant")
        .set({ deleted_at: now, updated_at: now })
        .where("product_id", "=", id)
        .where("deleted_at", "is", null)
        .execute();
      const left = await db
        .selectFrom("product_text")
        .select(["locale", "path"])
        .where("product_id", "=", id)
        .execute();
      await addresses.remember(db, "PRODUCT", id, left);
      // Its words stay for the modules that name it; its addresses are free for another product.
      await db
        .updateTable("product_text")
        .set({ path: id.replace("_", "-") })
        .where("product_id", "=", id)
        .execute();
    });
  }

  /** @param rows What is about a product, also a deleted one. @returns The same, with its title. */
  async titled<Row extends { product_id: string }>(
    rows: readonly Row[],
  ): Promise<(Row & { product_title: string })[]> {
    const { db, config } = this.deps;
    const texts = await readProductTexts(db, [...new Set(rows.map((row) => row.product_id))]);
    const main = config.defaultLocale;
    return rows.map((row) => ({
      ...row,
      product_title: textOf(texts.get(row.product_id) ?? {}, "title", main, main) ?? "",
    }));
  }

  /**
   * List the products, the last one first.
   *
   * @param query Which ones.
   * @returns What the list of the admin shows, and how many there are.
   */
  async list(query: {
    q?: string;
    status?: "DRAFT" | "PUBLISHED";
    category_id?: string;
    ids?: readonly string[];
    limit: number;
    offset: number;
  }) {
    const { db, config } = this.deps;
    const words = (query.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const found = db
      .selectFrom("product")
      .where("product.deleted_at", "is", null)
      .$if(Boolean(query.status), (all) => all.where("status", "=", query.status!))
      .$if(Boolean(query.ids), (all) => all.where("product.id", "=", anyOf(query.ids!)))
      .$if(Boolean(query.category_id), (all) =>
        all.where((row) =>
          row.exists(
            row
              .selectFrom("product_category as linked")
              .select("linked.product_id")
              .whereRef("linked.product_id", "=", "product.id")
              .where("linked.category_id", "=", query.category_id!),
          ),
        ),
      )
      .$if(words.length > 0, (all) =>
        all.where((row) =>
          row.exists(
            row
              .selectFrom("search_entry as entry")
              .select("entry.entity_id")
              .where("entry.kind", "=", "PRODUCT")
              .whereRef("entry.entity_id", "=", "product.id")
              .where((entry) =>
                entry.and(
                  words.map((word) =>
                    entry("entry.words", "like", `%${word.replace(/[\\%_]/g, "\\$&")}%`),
                  ),
                ),
              ),
          ),
        ),
      );
    const [products, { count }] = await Promise.all([
      found
        .select([
          "product.id",
          "handle",
          "kind",
          "status",
          "created_at",
          "updated_at",
          "sold_recently",
        ])
        .orderBy("created_at", "desc")
        .orderBy("product.id")
        .limit(query.limit)
        .offset(query.offset)
        .execute(),
      found.select(sql<number>`count(*)`.as("count")).executeTakeFirstOrThrow(),
    ]);
    const ids = products.map(({ id }) => id);
    const [texts, images, variants] = await Promise.all([
      readProductTexts(db, ids),
      firstPictures(db, ids),
      db
        .selectFrom("variant")
        .select(["id", "product_id", "sku", "title"])
        .where("product_id", "=", anyOf(ids))
        .where("deleted_at", "is", null)
        .orderBy("position")
        .execute(),
    ]);
    const stock = await this.deps.kinds.available(
      db,
      variants.map(({ id }) => id),
    );
    return {
      count,
      products: products.map((product) => {
        const own = variants.filter(({ product_id }) => product_id === product.id);
        const units = own.map(({ id }) => stock.get(id) ?? 0);
        return {
          ...product,
          title:
            textOf(
              texts.get(product.id) ?? {},
              "title",
              config.defaultLocale,
              config.defaultLocale,
            ) ?? product.handle,
          image: images.get(product.id) ?? null,
          variants: own.map(({ product_id: _product, ...variant }) => ({
            ...variant,
            stock: finite(stock.get(variant.id) ?? 0),
          })),
          /** Null when a variant is never out of stock. */
          stock: finite(units.reduce((sum, one) => sum + one, 0)),
        };
      }),
    };
  }

  /**
   * Read a product, as the page of the admin changes it.
   *
   * @param id The product.
   * @returns It, with what {@link save} takes.
   */
  async read(id: string) {
    const { db, hooks } = this.deps;
    const product = await db
      .selectFrom("product")
      .selectAll()
      .where("id", "=", id)
      .where("deleted_at", "is", null)
      .executeTakeFirst();
    if (!product) throw notFound("Unknown product");
    const [texts, media, categories, options, variants, safety, claims, own] = await Promise.all([
      readProductTexts(db, [id]),
      db
        .selectFrom("product_media")
        .innerJoin("media_file", "media_file.id", "product_media.media_id")
        .select(["media_file.id", "media_file.url", "media_file.name"])
        .where("product_id", "=", id)
        .orderBy("product_media.position")
        .execute(),
      db
        .selectFrom("product_category")
        .select("category_id")
        .where("product_id", "=", id)
        .execute(),
      readOptions(db, [id]),
      this.#readVariants(id),
      readSafety(db, id),
      db
        .selectFrom("approved_claim")
        .selectAll()
        .where("product_id", "=", id)
        .orderBy("created_at")
        .execute(),
      hooks.call("products.read", db, { ids: [id] }),
    ]);
    const fields = own.flatMap(({ module, answer }) => {
      const kept = answer.get(id);
      return kept ? [{ module, ...kept }] : [];
    });
    const { deleted_at: _deleted, ...known } = product;
    return {
      ...known,
      texts: texts.get(id) ?? {},
      media,
      category_ids: categories.map(({ category_id }) => category_id),
      options: (options.get(id) ?? []).map(({ title, translations, values }) => ({
        title,
        translations,
        values: values.map(({ value, translations: words }) => ({ value, translations: words })),
      })),
      variants: variants.map((variant) => ({
        ...variant,
        modules: Object.fromEntries(
          fields.flatMap(({ module, variants: all }) => {
            const its = all?.[variant.id];
            return its ? [[module, its]] : [];
          }),
        ),
      })),
      safety,
      claims,
      /** What each module keeps about it, by its name. */
      modules: Object.fromEntries(
        fields.flatMap(({ module, product: its }) => (its ? [[module, its]] : [])),
      ),
    };
  }

  /** @param id A product. @returns Its variants, as the admin changes them. */
  async #readVariants(id: string) {
    const { db, kinds } = this.deps;
    const variants = await db
      .selectFrom("variant")
      .select(["id", "sku", "title", "translations"])
      .where("product_id", "=", id)
      .where("deleted_at", "is", null)
      .orderBy("position")
      .execute();
    const ids = variants.map((variant) => variant.id);
    const [choices, prices, components, units] = await Promise.all([
      readChoices(db, ids),
      db
        .selectFrom("variant_price")
        .selectAll()
        .where("variant_id", "=", anyOf(ids))
        .orderBy("currency_code")
        .orderBy("min_quantity")
        .execute(),
      db
        .selectFrom("variant_component as held")
        .innerJoin("variant as part", "part.id", "held.component_id")
        .select(["held.variant_id as owner", "part.id as variant_id", "held.quantity", "part.sku"])
        .select("part.title")
        .where("held.variant_id", "=", anyOf(ids))
        .orderBy("part.sku")
        .execute(),
      kinds.available(db, ids),
    ]);
    return variants.map((variant) => ({
      ...variant,
      options: Object.fromEntries(
        (choices.get(variant.id) ?? []).map(({ option, value }) => [option.title, value.value]),
      ),
      prices: prices.flatMap(({ variant_id, ...price }) =>
        variant_id === variant.id ? [price] : [],
      ),
      components: components.flatMap(({ owner, ...part }) => (owner === variant.id ? [part] : [])),
      /** What can still be sold; null when there is no limit. */
      available: finite(units.get(variant.id) ?? 0),
    }));
  }

  /** @param input What someone writes. @throws {StoreError} If it cannot be. */
  #check({ options, variants, modules }: ProductInput): void {
    const named = [modules, ...(variants ?? []).map((variant) => variant.modules)].flatMap((one) =>
      Object.keys(one ?? {}),
    );
    const missing = named.find((name) => !this.deps.hooks.isOn(name));
    if (missing) throw invalid(`The module ${missing} is not turned on`);
    if (options && !variants) throw invalid("The options change with the variants");
    const skus = (variants ?? []).flatMap(({ sku }) => sku ?? []);
    if (new Set(skus).size < skus.length) throw invalid("Two variants have the same SKU");
    const choices = (variants ?? []).map((variant) =>
      JSON.stringify(Object.entries(variant.options).sort()),
    );
    if (new Set(choices).size < choices.length) throw invalid("Two variants have the same options");
  }

  /** @param db The transaction. @param id The product. @param input What is written. @returns Its row. */
  async #write(db: Db, id: string | null, input: ProductInput) {
    const { handle, status, vat_class } = input;
    const known = { handle, status, vat_class };
    const values = Object.fromEntries(
      Object.entries(known).filter(([, value]) => value !== undefined),
    ) as typeof known;
    if (id) {
      const row = await db
        .updateTable("product")
        .set({ ...values, updated_at: new Date() })
        .where("id", "=", id)
        .where("deleted_at", "is", null)
        .returningAll()
        .executeTakeFirst();
      if (!row) throw notFound("Unknown product");
      if (input.kind && input.kind !== row.kind) {
        throw invalid("A product keeps its kind: create another one");
      }
      return row;
    }
    const own = newId("prod");
    return db
      .insertInto("product")
      .values({
        ...{ ...values, id: own, kind: this.deps.kinds.choose(input.kind) },
        handle: await freeHandle(db, this.#handleOf(input, own)),
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  /** @param input What is written. @param id The product. @returns Its name in the files. */
  #handleOf({ handle, texts = {} }: ProductInput, id: string): { base: string; isGiven: boolean } {
    if (handle) return { base: handle, isGiven: true };
    const { defaultLocale } = this.deps.config;
    const title = texts[defaultLocale]?.title ?? Object.values(texts)[0]?.title ?? "";
    return { base: pathFromTitle(title) || id.replace("_", "-"), isGiven: false };
  }

  /** @param db The transaction. @param id The product. @param mediaIds Its pictures, in order. */
  async #savePictures(db: Db, id: string, mediaIds: readonly string[]): Promise<void> {
    await db.deleteFrom("product_media").where("product_id", "=", id).execute();
    const rows = [...new Set(mediaIds)].map((media_id, position) => ({
      product_id: id,
      media_id,
      position,
    }));
    if (rows.length > 0) await db.insertInto("product_media").values(rows).execute();
  }

  /** @param db The transaction. @param id The product. @param categoryIds Its categories. */
  async #classify(db: Db, id: string, categoryIds: readonly string[]): Promise<void> {
    await db.deleteFrom("product_category").where("product_id", "=", id).execute();
    const rows = [...new Set(categoryIds)].map((category_id) => ({ product_id: id, category_id }));
    if (rows.length > 0) await db.insertInto("product_category").values(rows).execute();
  }

  /**
   * Write the options. One that keeps its title keeps its id, so the variants keep their choices.
   *
   * @param db The transaction.
   * @param id The product.
   * @param options Every option.
   */
  async #saveOptions(db: Db, id: string, options: readonly OptionInput[]): Promise<void> {
    const titles = options.map(({ title }) => title);
    if (new Set(titles).size < titles.length) throw invalid("Two options have the same name");
    await db
      .deleteFrom("product_option")
      .where("product_id", "=", id)
      .where((row) => row.not(row("title", "=", anyOf(titles))))
      .execute();
    for (const [position, { title, translations, values }] of options.entries()) {
      const { id: option_id } = await db
        .insertInto("product_option")
        .values({
          ...{ id: newId("opt"), product_id: id, position, title },
          translations: json(translations ?? {}),
        })
        .onConflict((key) =>
          key.columns(["product_id", "title"]).doUpdateSet({
            position,
            ...(translations && { translations: json(translations) }),
          }),
        )
        .returning("id")
        .executeTakeFirstOrThrow();
      const all = [...new Map(values.map((one) => [one.value, one])).values()];
      if (all.length === 0) throw invalid(`The option ${title} has no value`);
      await db
        .deleteFrom("product_option_value")
        .where("option_id", "=", option_id)
        .where((row) => row.not(row("value", "=", anyOf(all.map(({ value }) => value)))))
        .execute();
      await db
        .insertInto("product_option_value")
        .values(
          all.map((one, index) => ({
            ...{ id: newId("optval"), option_id, position: index, value: one.value },
            translations: json(one.translations ?? {}),
          })),
        )
        .onConflict((key) =>
          key.columns(["option_id", "value"]).doUpdateSet({
            position: sql`excluded.position`,
            translations: sql`case when excluded.translations = '{}'::jsonb
              then product_option_value.translations else excluded.translations end`,
          }),
        )
        .execute();
    }
  }

  /** @param db The transaction. @param id The product. @param variants Every variant. @returns Them, with the id of each one. */
  async #saveVariants(
    db: Db,
    id: string,
    variants: readonly VariantInput[],
  ): Promise<(VariantInput & { id: string })[]> {
    const { prices } = this.deps;
    const known = new Set(await variantsOf(db, id));
    const unknown = variants.find((variant) => variant.id && !known.has(variant.id));
    if (unknown) throw invalid("A variant belongs to another product");
    const kept = new Set(variants.flatMap((variant) => variant.id ?? []));
    await this.#deleteVariants(
      db,
      [...known].filter((one) => !kept.has(one)),
    );
    const options = (await readOptions(db, [id])).get(id) ?? [];
    // Two variants may exchange their SKU: they first leave them.
    if (kept.size > 0) {
      await db.updateTable("variant").set({ sku: null }).where("id", "=", anyOf(kept)).execute();
    }
    const saved: (VariantInput & { id: string })[] = [];
    for (const [position, variant] of variants.entries()) {
      const translations = variant.title
        ? variant.translations
        : chosenIn(options, variant.options);
      const row = {
        position,
        sku: variant.sku || null,
        title: variant.title || chosenWords(options, variant.options) || "Default",
        ...(translations && { translations: json(translations) }),
      };
      const own = variant.id ?? newId("var");
      if (variant.id) {
        await db
          .updateTable("variant")
          .set({ ...row, updated_at: new Date() })
          .where("id", "=", own)
          .execute();
      } else {
        await db
          .insertInto("variant")
          .values({ id: own, product_id: id, ...row })
          .execute();
      }
      saved.push({ ...variant, id: own });
    }
    await this.#choose(db, saved, options);
    await this.#fillBundles(db, saved);
    await prices.replace(
      db,
      new Map(saved.flatMap((one) => (one.prices ? [[one.id, one.prices] as const] : []))),
    );
    return saved;
  }

  /** @param db The transaction. @param variants The variants. @param options The options of the product. */
  async #choose(
    db: Db,
    variants: readonly (VariantInput & { id: string })[],
    options: readonly ProductOption[],
  ): Promise<void> {
    if (variants.length === 0) return;
    const rows = variants.flatMap((variant) =>
      options.map((option) => {
        const value = option.values.find((one) => one.value === variant.options[option.title]);
        if (!value) {
          throw invalid(
            `The variant ${variant.sku ?? variant.title ?? ""} needs a value for ${option.title}`,
          );
        }
        return { variant_id: variant.id, option_id: option.id, value_id: value.id };
      }),
    );
    await db
      .deleteFrom("variant_option_value")
      .where("variant_id", "=", anyOf(variants.map(({ id }) => id)))
      .execute();
    if (rows.length > 0) await db.insertInto("variant_option_value").values(rows).execute();
  }

  /** @param db The transaction. @param variants The variants, with what the bundles hold. */
  async #fillBundles(db: Db, variants: readonly (VariantInput & { id: string })[]): Promise<void> {
    const changed = variants.filter(({ components }) => components);
    if (changed.length === 0) return;
    const rows = changed.flatMap(({ id, components = [] }) =>
      components.map((part) => ({
        ...{ variant_id: id, component_id: part.variant_id, quantity: part.quantity },
      })),
    );
    await db
      .deleteFrom("variant_component")
      .where("variant_id", "=", anyOf(changed.map(({ id }) => id)))
      .execute();
    if (rows.length === 0) return;
    const parts = await db
      .selectFrom("variant")
      .select("id")
      .select((row) =>
        row
          .exists(
            row
              .selectFrom("variant_component")
              .select("variant_id")
              .whereRef("variant_id", "=", "variant.id"),
          )
          .as("is_bundle"),
      )
      .where("id", "=", anyOf(rows.map(({ component_id }) => component_id)))
      .where("deleted_at", "is", null)
      .execute();
    const simple = new Set(parts.flatMap((part) => (part.is_bundle ? [] : [part.id])));
    const isWrong = rows.some(
      ({ variant_id, component_id }) =>
        !simple.has(component_id) ||
        component_id === variant_id ||
        rows.some((row) => row.variant_id === component_id),
    );
    if (isWrong) throw invalid("A bundle only holds variants that are not bundles");
    await db.insertInto("variant_component").values(rows).execute();
  }

  /** @param db The transaction. @param ids Variants that are not sold any more. */
  async #deleteVariants(db: Db, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const held = await db
      .selectFrom("variant_component as held")
      .innerJoin("variant as bundle", "bundle.id", "held.variant_id")
      .select(["bundle.sku", "bundle.title"])
      .where("held.component_id", "=", anyOf(ids))
      .where("bundle.deleted_at", "is", null)
      .executeTakeFirst();
    if (held) throw notAllowed(`The bundle ${held.sku ?? held.title} holds a deleted variant`);
    const now = new Date();
    await db
      .updateTable("variant")
      .set({ deleted_at: now, updated_at: now })
      .where("id", "=", anyOf(ids))
      .execute();
  }

  /**
   * Count what each product sold lately, by which the lists are sorted.
   *
   * @param now The current time.
   */
  async countSold(now: Date = new Date()): Promise<void> {
    const since = new Date(now.getTime() - SOLD_DAYS * DAY_MS);
    await this.deps.changes.run(async (db) => {
      const { numAffectedRows } = await sql`
        update product set sold_recently = counted.units
        from (
          select product.id, coalesce(sold.units, 0)::integer as units from product
          left join (
            select line.product_id, sum(line.current_quantity) as units
            from order_line line join "order" on "order".id = line.order_id
            where "order".status = 'OPEN' and "order".created_at >= ${since}
            group by line.product_id
          ) sold on sold.product_id = product.id
        ) counted
        where counted.id = product.id and product.sold_recently <> counted.units`.execute(db);
      if (numAffectedRows) touch(db, LISTS);
    });
  }
}

/** An option, with its values in order. */
export interface ProductOption {
  id: string;
  title: string;
  translations: Record<string, string>;
  values: { id: string; value: string; translations: Record<string, string> }[];
}

/** @param db The database. @param ids Products. @returns Their options by product. */
export async function readOptions(
  db: Db,
  ids: readonly string[],
): Promise<Map<string, ProductOption[]>> {
  const rows = await db
    .selectFrom("product_option as option")
    .innerJoin("product_option_value as value", "value.option_id", "option.id")
    .select(["option.product_id", "option.id", "option.title", "option.translations"])
    .select(["value.id as value_id", "value.value", "value.translations as value_translations"])
    .where("option.product_id", "=", anyOf(ids))
    .orderBy("option.product_id")
    .orderBy("option.position")
    .orderBy("option.id")
    .orderBy("value.position")
    .orderBy("value.id")
    .execute();
  const products = new Map<string, ProductOption[]>();
  for (const row of rows) {
    const options = products.get(row.product_id) ?? [];
    products.set(row.product_id, options);
    let option = options.find(({ id }) => id === row.id);
    if (!option) {
      option = { id: row.id, title: row.title, translations: row.translations, values: [] };
      options.push(option);
    }
    option.values.push({
      id: row.value_id,
      value: row.value,
      translations: row.value_translations,
    });
  }
  return products;
}

/** @param db The database. @param variantIds Variants. @returns The choices that make each one. */
export async function readChoices(db: Db, variantIds: readonly string[]) {
  const rows = await db
    .selectFrom("variant_option_value as choice")
    .innerJoin("product_option as option", "option.id", "choice.option_id")
    .innerJoin("product_option_value as value", "value.id", "choice.value_id")
    .select(["choice.variant_id", "option.title", "option.translations"])
    .select(["value.value", "value.translations as value_translations"])
    .where("choice.variant_id", "=", anyOf(variantIds))
    .orderBy("choice.variant_id")
    .orderBy("option.position")
    .execute();
  const choices = new Map<string, { option: Word; value: { value: string } & Words }[]>();
  for (const row of rows) {
    const own = choices.get(row.variant_id) ?? [];
    choices.set(row.variant_id, own);
    own.push({
      option: { title: row.title, translations: row.translations },
      value: { value: row.value, translations: row.value_translations },
    });
  }
  return choices;
}

interface Words {
  translations: Record<string, string>;
}
interface Word extends Words {
  title: string;
}

/** @param db The database. @param ids Products. @returns The address of the first picture of each. */
export async function firstPictures(db: Db, ids: readonly string[]): Promise<Map<string, string>> {
  const rows = await db
    .selectFrom("product_media")
    .innerJoin("media_file", "media_file.id", "product_media.media_id")
    .distinctOn("product_media.product_id")
    .select(["product_media.product_id", "media_file.url"])
    .where("product_media.product_id", "=", anyOf(ids))
    .orderBy("product_media.product_id")
    .orderBy("product_media.position")
    .execute();
  return new Map(rows.map(({ product_id, url }) => [product_id, url]));
}

/**
 * Find a name in the files that no other product has.
 *
 * @param db The transaction.
 * @param handle The one that is wanted. One that was given is taken as it is, or refused.
 * @returns The name.
 */
async function freeHandle(
  db: Db,
  { base, isGiven }: { base: string; isGiven: boolean },
): Promise<string> {
  if (isGiven) return base;
  const rows = await db
    .selectFrom("product")
    .select("handle")
    .where("handle", "like", `${base}%`)
    .where("deleted_at", "is", null)
    .execute();
  const taken = new Set(rows.map(({ handle }) => handle));
  let handle = base;
  for (let number = 2; taken.has(handle); number++) handle = `${base}-${number}`;
  return handle;
}

/** @param db The database. @param id A product. @returns Its variants that are sold. */
async function variantsOf(db: Db, id: string): Promise<string[]> {
  const rows = await db
    .selectFrom("variant")
    .select("id")
    .where("product_id", "=", id)
    .where("deleted_at", "is", null)
    .orderBy("position")
    .execute();
  return rows.map((row) => row.id);
}

/** @param units A number of units. @returns It, or null when there is no limit: JSON has no infinity. */
export const finite = (units: number): number | null => (Number.isFinite(units) ? units : null);

export type ProductRecord = Selectable<ProductTable>;

/**
 * Name a variant after its choices.
 *
 * @param options The options of the product.
 * @param chosen The choice for each option, by title.
 * @param locale The language; the words that were typed without it.
 * @returns The choices, such as `S / Red`.
 */
const chosenWords = (
  options: readonly ProductOption[],
  chosen: Readonly<Record<string, string>>,
  locale?: string,
): string =>
  options
    .flatMap(({ title, values }) => {
      const value = values.find((one) => one.value === chosen[title]);
      return value ? [(locale && value.translations[locale]) || value.value] : [];
    })
    .join(" / ");

/** @param options The options of a product. @param chosen The choices of a variant. @returns Its name in each language that has words of its own. */
function chosenIn(
  options: readonly ProductOption[],
  chosen: Readonly<Record<string, string>>,
): Record<string, string> {
  const locales = options.flatMap(({ values }) =>
    values.flatMap(({ translations }) => Object.keys(translations)),
  );
  return Object.fromEntries(
    [...new Set(locales)].map((locale) => [locale, chosenWords(options, chosen, locale)]),
  );
}
