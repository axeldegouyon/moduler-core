import { z } from "zod";
import { catalogSchema, checkCatalog } from "./catalog.js";
import { countryCodeSchema, localeSchema } from "./money.js";
import { mediaInPage, PAGE_ROLES } from "./pages.js";
import { imagePath, text } from "./schema.js";

const optionalText = z.string().trim().default("");
const email = z.email().transform((address) => address.toLowerCase());

/** A picture of the media library, which the pages show by its id: `![…](media:<id>)`. */
export const pictureSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "must have letters, digits, - or _ only"),
  /** Its path, from the folder of the file. */
  file: imagePath,
  name: text.optional(),
  /** What it shows, by language, for those who cannot see it. */
  alt: z.record(localeSchema, text).default({}),
});

export const pageSchema = z.strictObject({
  type: z.enum(["PAGE", "LEGAL", "BLOG"]).default("PAGE"),
  published: z.boolean().default(true),
  /** What the store uses it for, such as `terms`. */
  role: z.enum(PAGE_ROLES).nullable().default(null),
  tags: z.array(text).default([]),
  /** The picture at its top, by its id. */
  hero: z.string().nullable().default(null),
  /** When it was first shown; now by default. */
  publishedAt: z.iso.datetime().optional(),
  texts: z
    .record(
      localeSchema,
      z.strictObject({
        /** Its address without the language, such as `about` or `blog/choose-a-mug`. */
        path: text,
        title: text,
        description: optionalText,
        /** Markdown. */
        content: z.string().default(""),
        seoTitle: text.optional(),
        seoDescription: text.optional(),
      }),
    )
    .refine((texts) => Object.keys(texts).length > 0, { message: "needs at least one language" }),
});

const addressSchema = z.strictObject({
  firstName: optionalText,
  lastName: optionalText,
  company: optionalText,
  address1: text,
  address2: optionalText,
  postalCode: optionalText,
  city: optionalText,
  province: optionalText,
  country: countryCodeSchema,
  phone: optionalText,
  isDefaultShipping: z.boolean().default(false),
  isDefaultBilling: z.boolean().default(false),
});

export const customerSchema = z.strictObject({
  email,
  firstName: optionalText,
  lastName: optionalText,
  company: optionalText,
  phone: optionalText,
  /** The language of the emails. */
  locale: localeSchema.optional(),
  /** Only for someone who agreed to receive offers: when, and to which version of the policy. */
  marketing: z
    .strictObject({ agreedAt: z.iso.datetime().optional(), policyVersion: text.optional() })
    .optional(),
  addresses: z.array(addressSchema).default([]),
});

/** What an export writes and an import reads: products, pages and customers. */
export const storeFileSchema = catalogSchema
  .extend({
    pictures: z.array(pictureSchema).default([]),
    pages: z.array(pageSchema).default([]),
    customers: z.array(customerSchema).default([]),
  })
  .superRefine((file, ctx) => {
    checkCatalog(file, ctx);
    const report = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    const once = (values: readonly string[], path: (index: number) => (string | number)[]) => {
      const known = new Set<string>();
      values.forEach((value, index) => {
        if (known.has(value)) report(path(index), "is used twice");
        known.add(value);
      });
    };
    once(
      file.pictures.map(({ id }) => id),
      (index) => ["pictures", index, "id"],
    );
    once(
      file.customers.map((customer) => customer.email),
      (index) => ["customers", index, "email"],
    );
    const roles = file.pages.flatMap(({ role }, index) => (role ? [{ role, index }] : []));
    once(
      roles.map(({ role }) => role),
      (index) => ["pages", roles[index]!.index, "role"],
    );
    const addresses = file.pages.flatMap(({ texts }, index) =>
      Object.entries(texts).map(([locale, { path }]) => ({ locale, path, index })),
    );
    once(
      addresses.map(({ locale, path }) => `${locale}/${path}`),
      (index) => ["pages", addresses[index]!.index, "texts", addresses[index]!.locale, "path"],
    );
  });

/** The lists of a file that go with each kind of content. */
const LISTS = {
  product: ["attributes", "words", "categories", "products"],
  page: ["pictures", "pages"],
  customer: ["customers"],
} as const satisfies Record<string, readonly (keyof StoreFile)[]>;

/** What can be imported or exported alone. */
export type StoreFileKind = keyof typeof LISTS;
export const STORE_FILE_KINDS = Object.keys(LISTS) as readonly StoreFileKind[];

/**
 * Leave out of a file what is of another kind. Nothing is checked.
 *
 * @param content The content of a file.
 * @param kind What to keep.
 * @returns The same content, without the lists of the other kinds.
 */
export function onlyKind<Content extends object>(content: Content, kind: StoreFileKind): Content {
  const others = STORE_FILE_KINDS.filter((other) => other !== kind);
  const names = new Set<string>(others.flatMap((other) => LISTS[other]));
  return Object.fromEntries(
    Object.entries(content).filter(([name]) => !names.has(name)),
  ) as Content;
}

export type StoreFile = z.output<typeof storeFileSchema>;
export type StoreFileInput = z.input<typeof storeFileSchema>;

/** @param page A page of a file. @returns The ids of the pictures it shows. */
export function picturesOfPage({ hero, texts }: StoreFile["pages"][number]): string[] {
  const shown = Object.values(texts).flatMap(({ content }) => mediaInPage(content));
  return [...new Set([...(hero ? [hero] : []), ...shown])];
}
