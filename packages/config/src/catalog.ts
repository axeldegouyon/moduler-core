import { z } from "zod";
import { countryCodeSchema, currencyCodeSchema, localeSchema } from "./money.js";
import { isPath } from "./path.js";
import { imagePath, text } from "./schema.js";
import { subscriptionIntervalsSchema } from "./subscriptions.js";

const handle = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "must be a lower-case slug");
const price = z.number().nonnegative();
const prices = z
  .record(currencyCodeSchema, price)
  .refine((value) => Object.keys(value).length > 0, {
    message: "needs at least one currency",
  });

export const ATTRIBUTE_TYPES = ["text", "number", "boolean", "list"] as const;

/** A product attribute defined by the store, for example an ingredient list. */
const attributeSchema = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_]*$/, "must be a lower-case key"),
  label: text,
  type: z.enum(ATTRIBUTE_TYPES),
});
export type AttributeDefinition = z.output<typeof attributeSchema>;

const variantSchema = z.strictObject({
  sku: text,
  title: text,
  options: z.record(text, text).default({}),
  /** Weight in grams; a bundle without one weighs the sum of its components. */
  weightG: z.number().int().positive().optional(),
  prices,
  /** "Buy more, save more": unit price from a quantity. */
  tiers: z.array(z.strictObject({ from: z.number().int().min(2), prices })).default([]),
  supplier: z.strictObject({ sku: text, unitCost: price, currency: currencyCodeSchema }).optional(),
  /** Units available before the first supplier sync. */
  stock: z.number().int().nonnegative().optional(),
  /** The components of a bundle. */
  components: z
    .array(z.strictObject({ sku: text, quantity: z.number().int().positive() }))
    .default([]),
});

/** Where a product or a category is in a language, and what search engines show of it there. */
const seo = z
  .record(
    localeSchema,
    z.strictObject({
      /** The last part of its address. Without one, it keeps its own or gets one from its name. */
      path: z.string().refine(isPath, "must be a lower-case slug").optional(),
      /** Its own texts by default. */
      title: text.optional(),
      description: text.optional(),
    }),
  )
  .optional();

const productSchema = z.strictObject({
  handle,
  title: text,
  subtitle: text.optional(),
  description: z.string().default(""),
  categories: z.array(handle).default([]),
  /** Addresses, or paths of pictures next to the file, which the import uploads. */
  images: z.array(z.union([z.url(), imagePath])).default([]),
  published: z.boolean().default(true),
  /** How often the product can be delivered by subscription, in days; none by default. */
  subscriptionIntervalsDays: subscriptionIntervalsSchema.default([]),
  attributes: z.record(z.string(), z.unknown()).default({}),
  /** The texts in the other languages of the store; one that is missing stays in the main one. */
  translations: z
    .record(
      localeSchema,
      z.strictObject({
        title: text.optional(),
        subtitle: text.optional(),
        description: text.optional(),
        attributes: z.record(z.string(), z.unknown()).default({}),
      }),
    )
    .default({}),
  seo,
  safety: z
    .strictObject({
      manufacturerName: text,
      manufacturerAddress: text,
      manufacturerCountry: countryCodeSchema,
      responsiblePersonName: text.optional(),
      responsiblePersonAddress: text.optional(),
      identifier: text,
      warnings: z.record(localeSchema, text),
    })
    .optional(),
  claims: z
    .array(z.strictObject({ locale: localeSchema, text, evidence: text.optional() }))
    .default([]),
  variants: z.array(variantSchema).min(1),
});

export const categorySchema = z.strictObject({
  handle,
  name: text,
  description: z.string().default(""),
  parent: handle.optional(),
  published: z.boolean().default(true),
  translations: z
    .record(localeSchema, z.strictObject({ name: text.optional(), description: text.optional() }))
    .default({}),
  seo,
});

/** The lists of a file of products: what they share comes with them. */
export const productLists = {
  attributes: z.array(attributeSchema).default([]),
  /** Words that many products share, by language: variant titles, option names and values. */
  words: z.record(localeSchema, z.record(text, text)).default({}),
  products: z.array(productSchema).default([]),
};
export type ProductLists = {
  [Name in keyof typeof productLists]: z.output<(typeof productLists)[Name]>;
};
export type FileProduct = ProductLists["products"][number];
export type FileCategory = z.output<typeof categorySchema>;

/** Receives a problem, and where it is in the file. */
export type Report = (path: (string | number)[], message: string) => void;

/**
 * Report what is there twice in a list.
 *
 * @param values The values that must differ; an undefined one is left out.
 * @param at Where each one is in the file.
 * @param report Receives the problems.
 */
export function reportTwice(
  values: readonly (string | undefined)[],
  at: (index: number) => (string | number)[],
  report: Report,
): void {
  const known = new Set<string>();
  values.forEach((value, index) => {
    if (value === undefined) return;
    if (known.has(value)) report(at(index), "is used twice");
    known.add(value);
  });
}

/**
 * Report the handles and the addresses that are there twice.
 *
 * @param list The name of the list in the file.
 * @param items Its products or its categories.
 * @param report Receives the problems.
 */
export function checkAddresses(
  list: "products" | "categories",
  items: readonly (FileProduct | FileCategory)[],
  report: Report,
): void {
  reportTwice(
    items.map((item) => item.handle),
    (index) => [list, index, "handle"],
    report,
  );
  const paths = items.flatMap(({ seo: texts = {} }, index) =>
    Object.entries(texts).map(([locale, { path }]) => ({ locale, path, index })),
  );
  reportTwice(
    paths.map(({ locale, path }) => path && `${locale}/${path}`),
    (index) => [list, paths[index]!.index, "seo", paths[index]!.locale, "path"],
    report,
  );
}

/**
 * Report what no single product shows: what is there twice, and what refers to nothing.
 *
 * @param file The products, with what they share.
 * @param report Receives the problems.
 */
export function checkProducts(file: ProductLists, report: Report): void {
  const attributes = new Map(file.attributes.map((attribute) => [attribute.key, attribute.type]));
  const variants = file.products.flatMap((product) => product.variants);
  const simple = new Set(
    variants.filter((variant) => variant.components.length === 0).map((variant) => variant.sku),
  );
  const skus = new Set<string>();
  checkAddresses("products", file.products, report);
  file.products.forEach((product, index) => {
    const path = ["products", index];
    const checkAttributes = (values: Record<string, unknown>, at: (string | number)[]) => {
      for (const [key, value] of Object.entries(values)) {
        const type = attributes.get(key);
        if (!type) report([...at, key], "is not a defined attribute");
        else if (!isAttributeValue(type, value)) report([...at, key], `must be a ${type}`);
      }
    };
    checkAttributes(product.attributes, [...path, "attributes"]);
    for (const [locale, translation] of Object.entries(product.translations)) {
      checkAttributes(translation.attributes, [...path, "translations", locale, "attributes"]);
    }
    product.variants.forEach((variant, position) => {
      const at = [...path, "variants", position];
      if (skus.has(variant.sku)) report([...at, "sku"], "is used twice");
      skus.add(variant.sku);
      const isBundle = variant.components.length > 0;
      if (product.published && !variant.weightG && !isBundle)
        report([...at, "weightG"], "is required");
      for (const component of variant.components) {
        if (!simple.has(component.sku)) {
          report([...at, "components"], `${component.sku} is not a simple variant of this file`);
        }
      }
    });
  });
}

/**
 * Tell whether a value fits the type of a store attribute.
 *
 * @param type The attribute's type.
 * @param value The value.
 * @returns True when it fits.
 */
export function isAttributeValue(type: AttributeDefinition["type"], value: unknown): boolean {
  if (type === "list") {
    return Array.isArray(value) && value.every((entry) => typeof entry === "string");
  }
  return typeof value === (type === "text" ? "string" : type);
}

/**
 * Pick the texts of a language. `fr-BE` falls back on `fr`.
 *
 * @param translations Something in several languages.
 * @param locale The language wanted.
 * @returns The texts, or undefined when there are none.
 */
export function translationFor<T>(
  translations: Readonly<Record<string, T>>,
  locale: string,
): T | undefined {
  return translations[locale] ?? translations[locale.split("-")[0]!];
}
