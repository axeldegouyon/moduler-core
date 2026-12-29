import { basename } from "node:path";
import {
  editedLocales,
  type FileCategory,
  type FileProduct,
  type StoreConfig,
  type StoreFileOf,
  translationFor,
} from "@moduler/config";
import { ownLocales } from "../addresses/index.js";
import type { MediaLibrary } from "../media/index.js";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db } from "../platform/database.js";
import { invalid, StoreError } from "../platform/errors.js";
import type { PriceInput } from "../prices/index.js";
import { activeSupplierId, linkSupplierProducts } from "../supply/index.js";
import type { Categories } from "./categories.js";
import type { Claims } from "./claims.js";
import type { OptionInput, ProductInput, Products, VariantInput } from "./products.js";
import type { CategoryText, ProductText, TextInput } from "./texts.js";

type FileVariant = FileProduct["variants"][number];
type Words = StoreFileOf<"product">["words"];

/** How many records a file created, and how many it changed. */
export interface Count {
  created: number;
  updated: number;
}

/** Whoever the log names when nobody clicked. */
export const IMPORTER = "import";

interface Dependencies {
  db: Db;
  changes: Changes;
  products: Products;
  categories: Categories;
  claims: Claims;
  media: MediaLibrary;
  config: Pick<StoreConfig, "locales" | "preparing" | "defaultLocale">;
}

/**
 * Brings the products and the categories of a file. Running it twice changes nothing: a product is
 * found by its handle, a variant by its SKU.
 */
export class CatalogImport {
  /**
   * @param deps The services of the catalog.
   * @param readPicture Reads a picture next to the file.
   * @param leftOut Receives one line per thing that cannot come.
   */
  constructor(
    private readonly deps: Dependencies,
    private readonly readPicture: (path: string) => Promise<Buffer>,
    private readonly leftOut: string[],
  ) {}

  /** @param file The products. @returns What was done. */
  async products(file: StoreFileOf<"product">): Promise<Count> {
    const categories = await this.#categoriesOf(file.products);
    const count: Count = { created: 0, updated: 0 };
    const isBundle = (product: FileProduct) =>
      product.variants.some((variant) => variant.components.length > 0);
    // The bundles come last, because they hold the others.
    for (const bundles of [false, true]) {
      for (const product of file.products.filter((entry) => isBundle(entry) === bundles)) {
        try {
          count[await this.#importProduct(product, categories, file.words)] += 1;
        } catch (error) {
          if (!(error instanceof StoreError)) throw error;
          const message = `The product "${product.handle}": ${error.message}`;
          throw new StoreError(error.type, message);
        }
      }
    }
    return count;
  }

  /** @param categories The categories. @returns What was done. */
  async categories(categories: readonly FileCategory[]): Promise<Count> {
    const count: Count = { created: 0, updated: 0 };
    const handles = categories.map(({ handle }) => handle);
    const parents = categories.flatMap(({ parent }) => parent ?? []);
    const ids = await this.#knownCategories([...handles, ...parents]);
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
        throw invalid(`These categories are each other's parents: ${names}`);
      }
      const [category] = pending.splice(index, 1);
      const { handle, parent, published } = category!;
      const known = ids.get(handle);
      const id = await this.deps.categories.save(known ?? null, {
        handle,
        is_published: published,
        parent_id: parent ? ids.get(parent)! : null,
        texts: this.#categoryTexts(category!),
      });
      ids.set(handle, id);
      count[known ? "updated" : "created"] += 1;
      done.add(handle);
    }
    return count;
  }

  /** @param products The products of a file. @returns The id of each category that the store has. */
  async #categoriesOf(products: readonly FileProduct[]): Promise<Map<string, string>> {
    const wanted = products.flatMap((product) => product.categories);
    const known = await this.#knownCategories(wanted);
    for (const handle of new Set(wanted.filter((one) => !known.has(one)))) {
      const count = wanted.filter((one) => one === handle).length;
      this.leftOut.push(
        `The store has no category "${handle}": products that come without it: ${count}`,
      );
    }
    return known;
  }

  /** @param handles Categories. @returns The ids of those that the store has. */
  async #knownCategories(handles: readonly string[]): Promise<Map<string, string>> {
    const rows = await this.deps.db
      .selectFrom("category")
      .select(["id", "handle"])
      .where("handle", "=", anyOf(handles))
      .where("deleted_at", "is", null)
      .execute();
    return new Map(rows.map(({ id, handle }) => [handle, id]));
  }

  /** @param product A product. @param categories The ids of the categories. @param words The translations of short words. @returns What was done. */
  async #importProduct(
    product: FileProduct,
    categories: ReadonlyMap<string, string>,
    words: Words,
  ): Promise<keyof Count> {
    const { db, changes, products, claims } = this.deps;
    const existing = await db
      .selectFrom("product")
      .select("id")
      .where("handle", "=", product.handle)
      .where("deleted_at", "is", null)
      .executeTakeFirst();
    const known = existing ? await this.#knownVariants(existing.id) : new Map();
    const parts = await this.#variantIds(
      product.variants.flatMap(({ components }) => components.map(({ sku }) => sku)),
    );
    const { safety } = product;
    const input: ProductInput = {
      handle: product.handle,
      status: product.published ? "PUBLISHED" : "DRAFT",
      subscription_intervals: product.subscriptionIntervalsDays,
      texts: this.#productTexts(product),
      media_ids: await this.#pictures(product.images),
      category_ids: product.categories.flatMap((handle) => categories.get(handle) ?? []),
      options: optionsOf(product, words),
      variants: product.variants.map((variant): VariantInput => {
        const own = known.get(variant.sku);
        const isBundle = variant.components.length > 0;
        const translations = wordsOf(variant.title, words);
        return {
          ...(own && { id: own.id }),
          sku: variant.sku,
          title: variant.title,
          ...(translations && { translations }),
          weight_g: variant.weightG ?? null,
          options: variant.options,
          prices: pricesOf(variant),
          components: variant.components.map(({ sku, quantity }) => ({
            variant_id: parts.get(sku)!,
            quantity,
          })),
          // What is counted since then is right, and the file is not.
          ...(!isBundle && !own?.isCounted && { stock: variant.stock ?? null }),
        };
      }),
      ...(safety && {
        safety: {
          manufacturer_name: safety.manufacturerName,
          manufacturer_address: safety.manufacturerAddress,
          manufacturer_country: safety.manufacturerCountry,
          responsible_person_name: safety.responsiblePersonName ?? null,
          responsible_person_address: safety.responsiblePersonAddress ?? null,
          identifier: safety.identifier,
          warnings: safety.warnings,
        },
      }),
    };
    await changes.run(async (transaction) => {
      const id = await products.save(existing?.id ?? null, input, IMPORTER, transaction);
      await claims.add(
        product.claims.map((claim) => ({
          product_id: id,
          locale: claim.locale,
          claim_text: claim.text,
          evidence_ref: claim.evidence ?? null,
        })),
        transaction,
      );
      await this.#linkSupplier(transaction, product);
    });
    return existing ? "updated" : "created";
  }

  /** @param images Paths next to the file, or addresses. @returns The ids of the pictures. */
  async #pictures(images: readonly string[]): Promise<string[]> {
    const { media } = this.deps;
    const ids: string[] = [];
    for (const image of images) {
      if (URL.canParse(image)) ids.push(await media.link(image));
      else {
        const content = await this.readPicture(image);
        const { id } = await media.add({ name: basename(image), content, operatorId: IMPORTER });
        ids.push(id);
      }
    }
    return ids;
  }

  /** @param id A product. @returns Its variants by SKU, and whether their stock is counted. */
  async #knownVariants(id: string): Promise<Map<string, { id: string; isCounted: boolean }>> {
    const rows = await this.deps.db
      .selectFrom("variant")
      .select(["id", "sku"])
      .select((row) =>
        row
          .exists(
            row
              .selectFrom("stock_level")
              .select("variant_id")
              .whereRef("variant_id", "=", "variant.id"),
          )
          .as("is_counted"),
      )
      .where("product_id", "=", id)
      .where("deleted_at", "is", null)
      .execute();
    return new Map(
      rows.flatMap((row) =>
        row.sku ? [[row.sku, { id: row.id, isCounted: Boolean(row.is_counted) }] as const] : [],
      ),
    );
  }

  /** @param skus The SKUs of variants. @returns Their ids. */
  async #variantIds(skus: readonly string[], db: Db = this.deps.db): Promise<Map<string, string>> {
    if (skus.length === 0) return new Map();
    const rows = await db
      .selectFrom("variant")
      .select(["id", "sku"])
      .where("sku", "=", anyOf(skus))
      .where("deleted_at", "is", null)
      .execute();
    return new Map(rows.map(({ id, sku }) => [sku!, id]));
  }

  /** @param db The transaction. @param product What the supplier calls its variants. */
  async #linkSupplier(db: Db, { variants }: FileProduct): Promise<void> {
    const supplied = variants.filter(({ supplier }) => supplier);
    if (supplied.length === 0) return;
    const supplierId = await activeSupplierId(db);
    if (!supplierId) return;
    const ids = await this.#variantIds(
      supplied.map(({ sku }) => sku),
      db,
    );
    await linkSupplierProducts(
      db,
      supplied.map(({ sku, supplier }) => ({
        supplier_id: supplierId,
        variant_id: ids.get(sku)!,
        supplier_sku: supplier!.sku,
        unit_cost: supplier!.unitCost,
        currency_code: supplier!.currency,
      })),
      true,
    );
  }

  /** @param product A product. @returns Its words, for the languages that the store has. */
  #productTexts(product: FileProduct): Record<string, TextInput<ProductText>> {
    const { defaultLocale } = this.deps.config;
    const main = {
      title: product.title,
      subtitle: product.subtitle ?? null,
      description: product.description,
      attributes: product.attributes,
    };
    return this.#inEachLanguage((locale, isOwn) => {
      const text = isOwn
        ? translationFor(product.translations, locale)
        : product.translations[locale];
      const { attributes, ...words } = text ?? {};
      const hasAttributes = Object.keys(attributes ?? {}).length > 0;
      return {
        // What an operator translated, and the file does not have, is kept.
        ...(locale === defaultLocale ? main : { ...words, ...(hasAttributes && { attributes }) }),
        ...seoOf(product.seo?.[locale]),
      };
    });
  }

  /** @param category A category. @returns Its words, for the languages that the store has. */
  #categoryTexts(category: FileCategory): Record<string, TextInput<CategoryText>> {
    const { defaultLocale } = this.deps.config;
    return this.#inEachLanguage((locale, isOwn) => ({
      ...(locale === defaultLocale
        ? { name: category.name, description: category.description }
        : isOwn
          ? translationFor(category.translations, locale)
          : category.translations[locale]),
      ...seoOf(category.seo?.[locale]),
    }));
  }

  /** @param read Gives the words in a language, and says whether they are written once for it. @returns The words by language. */
  #inEachLanguage<Text extends object>(
    read: (locale: string, isOwn: boolean) => Text,
  ): Record<string, Text> {
    const own = ownLocales(this.deps.config);
    return Object.fromEntries(
      editedLocales(this.deps.config).flatMap((locale) => {
        const text = read(locale, own.includes(locale));
        return Object.keys(text).length > 0 ? [[locale, text]] : [];
      }),
    );
  }
}

/** @param seo What a file says for the search engines. @returns It, as the store writes it. */
function seoOf(seo: NonNullable<FileProduct["seo"]>[string] | undefined) {
  if (!seo) return {};
  return {
    ...(seo.path && { path: seo.path }),
    seo_title: seo.title ?? null,
    seo_description: seo.description ?? null,
  };
}

/** @param word A short text. @param words The translations of the file. @returns Its translations. */
function wordsOf(word: string, words: Words): Record<string, string> | undefined {
  const translations = Object.entries(words).flatMap(([locale, known]) =>
    known[word] ? [[locale, known[word]]] : [],
  );
  return translations.length > 0 ? Object.fromEntries(translations) : undefined;
}

/** @param product A product. @param words The translations of the file. @returns Its options, with every value that a variant has. */
function optionsOf({ variants }: FileProduct, words: Words): OptionInput[] {
  const values = new Map<string, Set<string>>();
  for (const { options } of variants) {
    for (const [title, value] of Object.entries(options)) {
      values.set(title, (values.get(title) ?? new Set()).add(value));
    }
  }
  return [...values].map(([title, all]) => ({
    title,
    translations: wordsOf(title, words),
    values: [...all].map((value) => ({ value, translations: wordsOf(value, words) })),
  }));
}

/** @param variant A variant. @returns Its prices, those of larger quantities included. */
function pricesOf({ prices, tiers }: FileVariant): PriceInput[] {
  return [{ from: 1, prices }, ...tiers].flatMap((tier) =>
    Object.entries(tier.prices).map(([currency_code, amount]) => ({
      currency_code,
      min_quantity: tier.from,
      amount,
    })),
  );
}
