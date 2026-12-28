import { z } from "zod";
import {
  categorySchema,
  checkAddresses,
  checkProducts,
  productLists,
  type Report,
  reportTwice,
} from "./catalog.js";
import { countryCodeSchema, localeSchema } from "./money.js";
import { mediaInPage, PAGE_ROLES } from "./pages.js";
import { imagePath, text } from "./schema.js";

const optionalText = z.string().trim().default("");
const email = z.email().transform((address) => address.toLowerCase());

/** A picture of the media library, which the pages show by its id: `![…](media:<id>)`. */
const pictureSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "must have letters, digits, - or _ only"),
  /** Its path, from the folder of the file. */
  file: imagePath,
  name: text.optional(),
  /** What it shows, by language, for those who cannot see it. */
  alt: z.record(localeSchema, text).default({}),
});

const pageSchema = z.strictObject({
  type: z.enum(["PAGE", "LEGAL", "ARTICLE"]).default("PAGE"),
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
        /** The last part of its address, such as `about`, or `choose-a-mug` for an article. */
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

const customerSchema = z.strictObject({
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

/** What an operator may do, from the most to the least. */
export const OPERATOR_ROLES = ["OWNER", "MANAGER", "SUPPORT"] as const;

/**
 * Tell whether a text is a password as the store keeps it: its hash, made with scrypt. The hash
 * says what it costs to check, so one that would hold the server back is refused.
 *
 * @param value A text in base64.
 * @returns True when it is one.
 */
function isPasswordHash(value: string): boolean {
  let bytes: number[];
  try {
    bytes = [...atob(value)].map((char) => char.charCodeAt(0));
  } catch {
    return false;
  }
  const [cost = 0, ...sizes] = bytes.slice(7, 16);
  const isAffordable =
    cost <= 17 && sizes.every((size, index) => size <= (index % 4 === 3 ? 8 : 0));
  return bytes.length === 96 && atob(value).startsWith("scrypt\0") && isAffordable;
}

/** Someone who uses the admin. Their second factor is not in a file: they set it up again. */
const operatorSchema = z.strictObject({
  email,
  firstName: optionalText,
  lastName: optionalText,
  phone: optionalText,
  role: z.enum(OPERATOR_ROLES),
  /** Never the password itself. */
  passwordHash: z.string().refine(isPasswordHash, "must be a hash that an export wrote"),
});

/** What can be in a file: one type for each file, named by its key `type`. */
const SCHEMAS = {
  product: z.strictObject({ type: z.literal("product"), ...productLists }),
  category: z.strictObject({
    type: z.literal("category"),
    categories: z.array(categorySchema).default([]),
  }),
  page: z.strictObject({
    type: z.literal("page"),
    pictures: z.array(pictureSchema).default([]),
    pages: z.array(pageSchema).default([]),
  }),
  account: z.strictObject({
    type: z.literal("account"),
    customers: z.array(customerSchema).default([]),
    operators: z.array(operatorSchema).default([]),
  }),
} as const;

export type StoreFileType = keyof typeof SCHEMAS;
/** In the order of an import: a product names its categories, and a page can show both. */
export const STORE_FILE_TYPES = ["category", "product", "page", "account"] as const;

/** What an export writes and an import reads: the products, the categories, the pages or the accounts. */
export const storeFileSchema = z
  .discriminatedUnion("type", [SCHEMAS.product, SCHEMAS.category, SCHEMAS.page, SCHEMAS.account])
  .superRefine((file, ctx) => {
    const report: Report = (path, message) => ctx.addIssue({ code: "custom", path, message });
    if (file.type === "product") checkProducts(file, report);
    if (file.type === "category") checkAddresses("categories", file.categories, report);
    if (file.type === "page") checkPages(file, report);
    if (file.type !== "account") return;
    for (const list of ["customers", "operators"] as const) {
      reportTwice(
        file[list].map((person) => person.email),
        (index) => [list, index, "email"],
        report,
      );
    }
  });

export type StoreFile = z.output<typeof storeFileSchema>;
export type StoreFileInput = z.input<typeof storeFileSchema>;
/** A file of one type. */
export type StoreFileOf<Type extends StoreFileType> = z.output<(typeof SCHEMAS)[Type]>;
export type StoreFileInputOf<Type extends StoreFileType> = z.input<(typeof SCHEMAS)[Type]>;

/** @param file The pages and their pictures. @param report Receives what is there twice. */
function checkPages({ pages, pictures }: StoreFileOf<"page">, report: Report): void {
  reportTwice(
    pictures.map(({ id }) => id),
    (index) => ["pictures", index, "id"],
    report,
  );
  reportTwice(
    pages.map(({ role }) => role ?? undefined),
    (index) => ["pages", index, "role"],
    report,
  );
  const addresses = pages.flatMap(({ texts }, index) =>
    Object.entries(texts).map(([locale, { path }]) => ({ locale, path, index })),
  );
  reportTwice(
    addresses.map(({ locale, path }) => `${locale}/${path}`),
    (index) => ["pages", addresses[index]!.index, "texts", addresses[index]!.locale, "path"],
    report,
  );
}

/** @param page A page of a file. @returns The ids of the pictures it shows. */
export function picturesOfPage({ hero, texts }: StoreFileOf<"page">["pages"][number]): string[] {
  const shown = Object.values(texts).flatMap(({ content }) => mediaInPage(content));
  return [...new Set([...(hero ? [hero] : []), ...shown])];
}
