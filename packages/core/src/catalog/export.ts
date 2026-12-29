import {
  type AttributeDefinition,
  categorySchema,
  type StoreConfig,
  type StoreFileInputOf,
} from "@moduler/config";
import { anyOf, type Db } from "../platform/database.js";
import { readSupplierProducts } from "../supply/index.js";
import type { PictureFiles } from "../transfer/index.js";
import type { Categories } from "./categories.js";
import type { Products } from "./products.js";
import type { CategoryText, ProductText } from "./texts.js";

type ProductLists = StoreFileInputOf<"product">;
type FileProduct = NonNullable<ProductLists["products"]>[number];
type FileVariant = FileProduct["variants"][number];
type FileCategory = NonNullable<StoreFileInputOf<"category">["categories"]>[number];
type KnownProduct = Awaited<ReturnType<Products["read"]>>;
type KnownVariant = KnownProduct["variants"][number];

/** How many products are read at once. */
const PAGE = 200;

interface Dependencies {
  db: Db;
  products: Products;
  categories: Categories;
  pictures: Pick<PictureFiles, "copy">;
  config: Pick<StoreConfig, "defaultLocale">;
}

/** Writes the catalog in the format that an import reads. */
export class CatalogExport {
  readonly #attributes = new Map<string, AttributeDefinition>();
  readonly #words: Record<string, Record<string, string>> = {};

  /**
   * @param deps The services of the catalog.
   * @param leftOut Receives one line per thing that the file cannot hold.
   */
  constructor(
    private readonly deps: Dependencies,
    private readonly leftOut: string[],
  ) {}

  /** @returns The categories. */
  async categories(): Promise<StoreFileInputOf<"category">> {
    const rows = await this.#categoryRows();
    const handles = new Map(rows.map(({ id, handle }) => [id, handle]));
    const { defaultLocale } = this.deps.config;
    const categories = rows.map((row): FileCategory => {
      const parent = handles.get(row.parent_id ?? "");
      return {
        handle: row.handle,
        name: row.name,
        description: row.texts[defaultLocale]?.description ?? "",
        ...(parent && { parent }),
        published: row.is_published,
        translations: this.#others(row.texts, ({ name, description }) => ({
          ...(name && { name }),
          ...(description && { description }),
        })),
        ...seoOf(row.texts),
      };
    });
    return { type: "category", categories };
  }

  /** @returns The products, with the words and the attributes that they use. */
  async products(): Promise<ProductLists> {
    const { db, products: service } = this.deps;
    const handles = new Map((await this.#categoryRows()).map(({ id, handle }) => [id, handle]));
    const products: FileProduct[] = [];
    for (let last = ""; ;) {
      const rows = await db
        .selectFrom("product")
        .select(["id", "handle"])
        .where("deleted_at", "is", null)
        .where("handle", ">", last)
        .orderBy("handle")
        .limit(PAGE)
        .execute();
      for (const { id } of rows) {
        products.push(await this.#describe(await service.read(id), handles));
      }
      if (rows.length < PAGE) break;
      last = rows.at(-1)!.handle;
    }
    const attributes = [...this.#attributes.values()];
    return { type: "product", attributes, words: this.#words, products };
  }

  /** @returns The categories that the file can hold. */
  async #categoryRows() {
    const rows = await this.deps.categories.list();
    const isValid = ({ handle, name }: { handle: string; name: string }) =>
      categorySchema.safeParse({ handle, name }).success;
    for (const { name } of rows.filter((row) => !isValid(row))) {
      const line = `Left out of categories: ${name} (its handle must be a lower-case slug)`;
      if (!this.leftOut.includes(line)) this.leftOut.push(line);
    }
    return rows.filter(isValid).sort((a, b) => (a.handle < b.handle ? -1 : 1));
  }

  /** @param product A product. @param handles The names of the categories. @returns It, as the file holds it. */
  async #describe(
    product: KnownProduct,
    handles: ReadonlyMap<string, string>,
  ): Promise<FileProduct> {
    const { db, config } = this.deps;
    const { safety, claims, variants } = product;
    const main = product.texts[config.defaultLocale];
    const supplied = await readSupplierProducts(
      db,
      variants.map(({ id }) => id),
    );
    this.#learnWords(product);
    return {
      handle: product.handle,
      title: main?.title ?? product.handle,
      ...(main?.subtitle && { subtitle: main.subtitle }),
      description: main?.description ?? "",
      categories: product.category_ids.flatMap((id) => handles.get(id) ?? []).sort(),
      images: await this.#pictures(product),
      published: product.status === "PUBLISHED",
      subscriptionIntervalsDays: product.subscription_intervals,
      attributes: this.#attributesOf(main?.attributes ?? {}),
      translations: this.#others(product.texts, ({ title, subtitle, description, attributes }) => {
        const own = this.#attributesOf(attributes);
        return {
          ...(title && { title }),
          ...(subtitle && { subtitle }),
          ...(description && { description }),
          ...(Object.keys(own).length > 0 && { attributes: own }),
        };
      }),
      ...seoOf(product.texts),
      ...(safety && {
        safety: {
          manufacturerName: safety.manufacturer_name,
          manufacturerAddress: safety.manufacturer_address,
          manufacturerCountry: safety.manufacturer_country,
          ...(safety.responsible_person_name && {
            responsiblePersonName: safety.responsible_person_name,
          }),
          ...(safety.responsible_person_address && {
            responsiblePersonAddress: safety.responsible_person_address,
          }),
          identifier: safety.identifier,
          warnings: safety.warnings,
        },
      }),
      claims: claims.map(({ locale, claim_text, evidence_ref }) => ({
        locale,
        text: claim_text,
        ...(evidence_ref && { evidence: evidence_ref }),
      })),
      variants: variants.map((variant) => {
        const from = supplied.find(({ variant_id }) => variant_id === variant.id);
        return {
          ...variantOf(variant),
          ...(from && {
            supplier: {
              sku: from.supplier_sku,
              unitCost: from.unit_cost,
              currency: from.currency_code,
            },
          }),
        };
      }),
    };
  }

  /** @param product A product. @returns Its pictures: a path next to the file, or an address. */
  async #pictures({ media }: KnownProduct): Promise<string[]> {
    const rows = await this.deps.db
      .selectFrom("media_file")
      .select(["id", "file_key", "url", "name"])
      .where("id", "=", anyOf(media.map(({ id }) => id)))
      .execute();
    const paths: string[] = [];
    for (const { id } of media) {
      const path = await this.deps.pictures.copy(rows.find((row) => row.id === id)!);
      if (path) paths.push(path);
    }
    return paths;
  }

  /** @param values Attributes. @returns Those that say something. Their definitions are guessed from them. */
  #attributesOf(values: Record<string, unknown>): Record<string, unknown> {
    const known = Object.entries(values).filter(([, value]) => value !== null && value !== "");
    for (const [key, value] of known) {
      if (this.#attributes.has(key)) continue;
      const type = Array.isArray(value) ? "list" : typeof value;
      this.#attributes.set(key, {
        key,
        label: `${key[0]!.toUpperCase()}${key.slice(1)}`.replaceAll("_", " "),
        type: type === "list" || type === "number" || type === "boolean" ? type : "text",
      });
    }
    return Object.fromEntries(known);
  }

  /** @param product A product, whose options and variants have translations. The file holds each word once. */
  #learnWords({ options, variants }: KnownProduct): void {
    const said = [
      ...variants.map(({ title, translations }) => ({ word: title, translations })),
      ...options.flatMap((option) => [
        { word: option.title, translations: option.translations },
        ...option.values.map(({ value, translations }) => ({ word: value, translations })),
      ]),
    ];
    for (const { word, translations } of said) {
      for (const [locale, text] of Object.entries(translations)) {
        if (!text || !word) continue;
        const words = (this.#words[locale] ??= {});
        const known = (words[word] ??= text);
        if (known === text) continue;
        const line = `"${word}" has several translations (${locale}): "${known}" is used everywhere`;
        if (!this.leftOut.includes(line)) this.leftOut.push(line);
      }
    }
  }

  /** @param texts Words by language. @param read What the file keeps of them. @returns The translations that say something. */
  #others<Text, Kept extends object>(
    texts: Readonly<Record<string, Text>>,
    read: (text: Text) => Kept,
  ): Record<string, Kept> {
    return Object.fromEntries(
      Object.entries(texts)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .flatMap(([locale, text]) => {
          if (locale === this.deps.config.defaultLocale) return [];
          const kept = read(text);
          return Object.keys(kept).length > 0 ? [[locale, kept]] : [];
        }),
    );
  }
}

/** @param texts Words by language. @returns The addresses, and what search engines show. */
function seoOf(texts: Readonly<Record<string, ProductText | CategoryText>>) {
  return {
    seo: Object.fromEntries(
      Object.entries(texts)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([locale, { path, seo_title, seo_description }]) => [
          locale,
          {
            path,
            ...(seo_title && { title: seo_title }),
            ...(seo_description && { description: seo_description }),
          },
        ]),
    ),
  };
}

/** @param variant A variant. @returns It, as the file holds it. */
function variantOf(variant: KnownVariant): FileVariant {
  const from = (quantity: number) =>
    Object.fromEntries(
      variant.prices.flatMap(({ min_quantity, currency_code, amount }) =>
        min_quantity === quantity ? [[currency_code, amount]] : [],
      ),
    );
  const steps = [...new Set(variant.prices.map(({ min_quantity }) => min_quantity))];
  const isBundle = variant.components.length > 0;
  return {
    sku: variant.sku ?? "",
    title: variant.title,
    options: variant.options,
    ...(variant.weight_g && { weightG: variant.weight_g }),
    prices: from(1),
    tiers: steps
      .filter((step) => step > 1)
      .sort((a, b) => a - b)
      .map((step) => ({ from: step, prices: from(step) })),
    ...(!isBundle && variant.stock !== null && { stock: variant.stock }),
    // An empty one makes the bundle refused, with its name.
    components: variant.components.map(({ sku, quantity }) => ({ sku: sku ?? "", quantity })),
  };
}
