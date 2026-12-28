import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import {
  type AttributeDefinition,
  categorySchema,
  type StoreFileInputOf,
  SUBSCRIPTION_INTERVALS_KEY,
} from "@moduler/config";
import { PRODUCT_INFO_MODULE } from "../../modules/product-info";
import type ProductInfoModuleService from "../../modules/product-info/service";
import { CATALOG_TEXTS_MODULE } from "../../modules/catalog-texts";
import type CatalogTextsModuleService from "../../modules/catalog-texts/service";
import type { CatalogKind, CatalogTexts } from "../../modules/catalog-texts/service";
import type SupplyModuleService from "../../modules/supply/service";
import { DEFAULT_OPTION, UNLIMITED_STOCK } from "./catalog-import";
import type { PictureFiles } from "./picture-files";

type ProductLists = StoreFileInputOf<"product">;
type FileProduct = NonNullable<ProductLists["products"]>[number];
type FileVariant = FileProduct["variants"][number];
type FileCategory = NonNullable<StoreFileInputOf<"category">["categories"]>[number];
type Texts = Record<string, string | null>;

interface Dependencies {
  container: MedusaContainer;
  supply: Pick<SupplyModuleService, "listSuppliers" | "listSupplierProducts">;
  pictures: Pick<PictureFiles, "fromUrl">;
}

const PAGE = 100;

interface CategoryRow {
  id: string;
  handle: string;
  name: string;
  description: string | null;
  is_active: boolean;
  parent_category_id: string | null;
}

interface PriceRow {
  amount: number;
  currency_code: string;
  min_quantity: number | null;
  price_list_id: string | null;
  price_rules: unknown[] | null;
}

interface VariantRow {
  id: string;
  sku: string | null;
  title: string;
  weight: number | null;
  options: { id: string; value: string; option: { id: string; title: string } }[];
  price_set: { prices: PriceRow[] } | null;
  inventory_items: {
    inventory_item_id: string;
    required_quantity: number;
    inventory: { sku: string | null; location_levels: { stocked_quantity: number }[] } | null;
  }[];
}

interface ProductRow {
  id: string;
  handle: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  status: string;
  thumbnail: string | null;
  metadata: Record<string, unknown> | null;
  images: { url: string; rank: number }[];
  categories: { id: string }[];
  variants: VariantRow[];
}

const PRODUCT_FIELDS = [
  ...["id", "handle", "title", "subtitle", "description", "status", "thumbnail", "metadata"],
  ...["images.url", "images.rank", "categories.id"],
  ...["variants.id", "variants.sku", "variants.title", "variants.weight"],
  ...["variants.options.id", "variants.options.value"],
  ...["variants.options.option.id", "variants.options.option.title"],
  ...["variants.price_set.prices.*", "variants.price_set.prices.price_rules.*"],
  "variants.inventory_items.inventory_item_id",
  "variants.inventory_items.required_quantity",
  "variants.inventory_items.inventory.sku",
  "variants.inventory_items.inventory.location_levels.stocked_quantity",
];

/** Reads what `CatalogImport` writes, drafts included, and copies the pictures. */
export class CatalogExport {
  private readonly attributes = new Map<string, AttributeDefinition>();
  private readonly words: Record<string, Record<string, string>> = {};

  /**
   * @param deps The services it relies on.
   * @param leftOut Receives what cannot be given as it is, and why.
   */
  constructor(
    private readonly deps: Dependencies,
    private readonly leftOut: string[],
  ) {}

  /** @returns Every category, by handle. */
  async categories(): Promise<StoreFileInputOf<"category">> {
    const rows = await this.categoryRows();
    for (const { name } of rows.filter((row) => !isValid(row))) {
      this.leftOut.push(`Left out of categories: ${name} (its handle must be a lower-case slug)`);
    }
    return { type: "category", categories: await this.describe(rows.filter(isValid)) };
  }

  /** @returns Every product by handle, with what they share. */
  async products(): Promise<ProductLists> {
    const categories = (await this.categoryRows()).filter(isValid);
    const handles = new Map(categories.map(({ id, handle }) => [id, handle]));
    const rows = await this.rows();
    const components = componentsOf(rows.flatMap(({ variants }) => variants));
    const products: FileProduct[] = [];
    for (let start = 0; start < rows.length; start += PAGE) {
      products.push(
        ...(await this.describeProducts(rows.slice(start, start + PAGE), handles, components)),
      );
    }
    const attributes = [...this.attributes.values()];
    return { type: "product", attributes, words: this.words, products };
  }

  /** @returns Every category of the store, by handle. */
  private async categoryRows(): Promise<CategoryRow[]> {
    const { data } = await this.query().graph({
      entity: "product_category",
      fields: ["id", "handle", "name", "description", "is_active", "parent_category_id"],
    });
    return (data as unknown as CategoryRow[]).sort((a, b) => (a.handle < b.handle ? -1 : 1));
  }

  /** @param rows Categories of the store. @returns Them, as a file writes them. */
  private async describe(rows: readonly CategoryRow[]): Promise<FileCategory[]> {
    const handles = new Map(rows.map(({ id, handle }) => [id, handle]));
    const ids = [...handles.keys()];
    const [translations, seo] = await Promise.all([
      this.translations(ids),
      this.seo("CATEGORY", ids),
    ]);
    return rows.map((row) => {
      const parent = handles.get(row.parent_category_id ?? "");
      return {
        handle: row.handle,
        name: row.name,
        description: row.description ?? "",
        ...(parent && { parent }),
        published: row.is_active,
        translations: Object.fromEntries(
          Object.entries(translations.get(row.id) ?? {}).map(([locale, texts]) => [
            locale,
            pick(texts, ["name", "description"]),
          ]),
        ),
        ...withSeo(seo[row.id]),
      };
    });
  }

  /** @returns Every product, by handle. */
  private async rows(): Promise<ProductRow[]> {
    const rows: ProductRow[] = [];
    for (;;) {
      const { data } = await this.query().graph({
        entity: "product",
        fields: PRODUCT_FIELDS,
        pagination: { skip: rows.length, take: PAGE, order: { handle: "ASC" } },
      });
      rows.push(...(data as unknown as ProductRow[]));
      if (data.length < PAGE) return rows;
    }
  }

  /** @returns A page of products, as a file writes them. */
  private async describeProducts(
    rows: readonly ProductRow[],
    handles: ReadonlyMap<string, string>,
    components: ReadonlyMap<string, FileVariant["components"]>,
  ): Promise<FileProduct[]> {
    const { container, supply } = this.deps;
    const info = container.resolve<ProductInfoModuleService>(PRODUCT_INFO_MODULE);
    const ids = rows.map(({ id }) => id);
    const variants = rows.flatMap((row) => row.variants);
    const [supplier] = await supply.listSuppliers({ is_active: true } as never);
    const [translations, seo, safety, claims, supplied] = await Promise.all([
      this.translations([...ids, ...variants.flatMap(translatedIds)]),
      this.seo("PRODUCT", ids),
      info.listProductSafetyInfos({ product_id: ids }),
      info.listApprovedClaims({ product_id: ids }, { order: { locale: "ASC", claim_text: "ASC" } }),
      supplier
        ? supply.listSupplierProducts({
            supplier_id: supplier.id,
            variant_id: variants.map(({ id }) => id),
          })
        : [],
    ]);
    const products: FileProduct[] = [];
    for (const row of rows) {
      const metadata = row.metadata ?? {};
      const attributes = (metadata.attributes ?? {}) as Record<string, unknown>;
      const translated = (metadata.attribute_translations ?? {}) as Record<
        string,
        typeof attributes
      >;
      const texts = translations.get(row.id) ?? {};
      const intervals = metadata[SUBSCRIPTION_INTERVALS_KEY];
      const own = safety.find(({ product_id }) => product_id === row.id);
      for (const variant of row.variants) this.learnWords(variant, translations);
      products.push({
        handle: row.handle,
        title: row.title,
        ...pick({ subtitle: row.subtitle }, ["subtitle"]),
        description: row.description ?? "",
        categories: row.categories.flatMap(({ id }) => handles.get(id) ?? []),
        images: await this.pictures(row),
        published: row.status === "published",
        subscriptionIntervalsDays: Array.isArray(intervals) ? (intervals as number[]) : [],
        attributes: this.attributesOf(attributes),
        translations: Object.fromEntries(
          [...new Set([...Object.keys(texts), ...Object.keys(translated)])].sort().map((locale) => [
            locale,
            {
              ...pick(texts[locale] ?? {}, ["title", "subtitle", "description"]),
              attributes: this.attributesOf(translated[locale] ?? {}),
            },
          ]),
        ),
        ...withSeo(seo[row.id]),
        ...(own && {
          safety: {
            manufacturerName: own.manufacturer_name,
            manufacturerAddress: own.manufacturer_address,
            manufacturerCountry: own.manufacturer_country,
            ...(own.responsible_person_name && {
              responsiblePersonName: own.responsible_person_name,
            }),
            ...(own.responsible_person_address && {
              responsiblePersonAddress: own.responsible_person_address,
            }),
            identifier: own.product_identifier,
            warnings: own.warnings as Record<string, string>,
          },
        }),
        claims: claims
          .filter(({ product_id }) => product_id === row.id)
          .map(({ locale, claim_text, evidence_ref }) => ({
            locale,
            text: claim_text,
            ...(evidence_ref && { evidence: evidence_ref }),
          })),
        variants: row.variants.map((variant) => {
          const from = supplied.find(({ variant_id }) => variant_id === variant.id);
          return {
            ...variantOf(variant, components.get(variant.id) ?? []),
            ...(from && {
              supplier: {
                sku: from.supplier_sku,
                unitCost: Number(from.unit_cost),
                currency: from.currency_code,
              },
            }),
          };
        }),
      });
    }
    return products;
  }

  /** @returns The pictures of a product, the one that lists show first. */
  private async pictures({ thumbnail, images }: ProductRow): Promise<string[]> {
    const sorted = [...images].sort((a, b) => a.rank - b.rank).map(({ url }) => url);
    const urls = new Set([...(thumbnail ? [thumbnail] : []), ...sorted]);
    const paths: string[] = [];
    for (const url of urls) paths.push(await this.deps.pictures.fromUrl(url));
    return [...new Set(paths)];
  }

  /** @returns The attributes that have a value, once their types are noted. */
  private attributesOf(values: Record<string, unknown>): Record<string, unknown> {
    const known = Object.entries(values).filter(([, value]) => value !== null && value !== "");
    for (const [key, value] of known) {
      if (this.attributes.has(key)) continue;
      const type = Array.isArray(value) ? "list" : typeof value;
      this.attributes.set(key, {
        key,
        label: `${key[0]!.toUpperCase()}${key.slice(1)}`.replaceAll("_", " "),
        type: type === "list" || type === "number" || type === "boolean" ? type : "text",
      });
    }
    return Object.fromEntries(known);
  }

  /** Note how the title and the options of a variant are said in the other languages. */
  private learnWords(
    variant: VariantRow,
    translations: ReadonlyMap<string, Record<string, Texts>>,
  ): void {
    const said = [
      [variant.id, "title", variant.title] as const,
      ...variant.options.flatMap(({ id, value, option }) => [
        [id, "value", value] as const,
        [option.id, "title", option.title] as const,
      ]),
    ];
    for (const [id, field, word] of said) {
      for (const [locale, texts] of Object.entries(translations.get(id) ?? {})) {
        const text = texts[field];
        if (!text || !word) continue;
        const words = (this.words[locale] ??= {});
        const known = (words[word] ??= text);
        if (known === text) continue;
        const line = `"${word}" has several translations (${locale}): "${known}" is used everywhere`;
        if (!this.leftOut.includes(line)) this.leftOut.push(line);
      }
    }
  }

  /** @param ids Records. @returns Their texts in the other languages, by record and language. */
  private async translations(ids: string[]): Promise<Map<string, Record<string, Texts>>> {
    const byId = new Map<string, Record<string, Texts>>();
    if (ids.length === 0) return byId;
    const rows = await this.deps.container
      .resolve(Modules.TRANSLATION)
      .listTranslations({ reference_id: [...new Set(ids)] });
    for (const { reference_id, locale_code, translations } of rows) {
      const texts = { ...byId.get(reference_id), [locale_code]: translations as Texts };
      byId.set(reference_id, texts);
    }
    return byId;
  }

  /** @returns Where these records are, and what search engines show, by record and language. */
  private seo(kind: CatalogKind, ids: string[]): Promise<CatalogTexts> {
    return this.deps.container
      .resolve<CatalogTextsModuleService>(CATALOG_TEXTS_MODULE)
      .read(kind, ids);
  }

  private query() {
    return this.deps.container.resolve(ContainerRegistrationKeys.QUERY);
  }
}

/** @param row A category. @returns Whether a file can name it. */
const isValid = ({ handle, name }: CategoryRow): boolean =>
  categorySchema.safeParse({ handle, name }).success;

/** @param variant A variant. @returns The ids of what has translations in it. */
function translatedIds({ id, options }: VariantRow): string[] {
  return [id, ...options.flatMap((value) => [value.id, value.option.id])];
}

/**
 * Find what each bundle is made of. A bundle counts the stock of other variants.
 *
 * @param variants Every variant of the store.
 * @returns The components of the bundles, by variant.
 */
function componentsOf(variants: readonly VariantRow[]): Map<string, FileVariant["components"]> {
  const single = variants.filter(({ inventory_items }) => inventory_items.length === 1);
  const owners = new Map<string, VariantRow>();
  for (const variant of single) {
    const [{ inventory_item_id, inventory }] = variant.inventory_items;
    const isOwn = inventory?.sku === variant.sku;
    if (isOwn || !owners.has(inventory_item_id)) owners.set(inventory_item_id, variant);
  }
  return new Map(
    variants
      .filter(({ id, inventory_items: items }) =>
        items.some((item) => owners.get(item.inventory_item_id)?.id !== id),
      )
      .map(({ id, inventory_items }) => [
        id,
        inventory_items.map((item) => ({
          // An empty one makes the bundle refused, with its name.
          sku: owners.get(item.inventory_item_id)?.sku ?? "",
          quantity: item.required_quantity,
        })),
      ]),
  );
}

/** @param row A variant. @param components What it is made of. @returns It, for a file. */
function variantOf(row: VariantRow, components: FileVariant["components"] = []): FileVariant {
  const options = Object.fromEntries(row.options.map(({ value, option }) => [option.title, value]));
  const hasNone = row.options.length === 1 && options[DEFAULT_OPTION] === row.title;
  // Those of a sale, a region or a group of customers are not the price of the product.
  const prices = (row.price_set?.prices ?? []).filter(
    ({ price_list_id, price_rules }) => !price_list_id && !price_rules?.length,
  );
  const from = (quantity: number) =>
    Object.fromEntries(
      prices
        .filter(({ min_quantity }) => Number(min_quantity ?? 1) === quantity)
        .map(({ currency_code, amount }) => [currency_code, Number(amount)]),
    );
  const steps = [...new Set(prices.map(({ min_quantity }) => Number(min_quantity ?? 1)))];
  const levels = row.inventory_items[0]?.inventory?.location_levels ?? [];
  const stock = levels.reduce((sum, level) => sum + Number(level.stocked_quantity), 0);
  // Sales lower the count of what is never out of stock.
  const isCounted = components.length === 0 && levels.length > 0 && stock < UNLIMITED_STOCK / 2;
  return {
    sku: row.sku ?? "",
    title: row.title,
    options: hasNone ? {} : options,
    ...(row.weight && { weightG: Math.round(Number(row.weight)) }),
    prices: from(1),
    tiers: steps
      .filter((step) => step > 1)
      .sort((a, b) => a - b)
      .map((step) => ({ from: step, prices: from(step) })),
    ...(isCounted && { stock: Math.max(0, stock) }),
    components,
  };
}

/** @param texts Texts. @param fields Those wanted. @returns Those that say something. */
function pick<F extends string>(texts: Texts, fields: readonly F[]): Partial<Record<F, string>> {
  return Object.fromEntries(
    fields.flatMap((field) => (texts[field]?.trim() ? [[field, texts[field]]] : [])),
  ) as Partial<Record<F, string>>;
}

/** @param texts The addresses and the texts for search engines, by language. @returns For a file. */
function withSeo(texts: CatalogTexts[string] | undefined) {
  if (!texts) return {};
  return {
    seo: Object.fromEntries(
      Object.entries(texts).map(([locale, { path, seo_title, seo_description }]) => [
        locale,
        {
          path,
          ...pick({ title: seo_title, description: seo_description }, ["title", "description"]),
        },
      ]),
    ),
  };
}
