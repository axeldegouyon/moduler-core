import type { HttpBindings } from "@hono/node-server";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import type { CustomerRecord } from "./customers/index.js";
import type { Features } from "./features.js";
import { CsvError, parseCsv, toCsv } from "./platform/csv.js";
import { invalid } from "./platform/errors.js";

/** Who is signed in to the admin. */
export interface SignedInOperator {
  id: string;
  email: string;
  name: string;
  role: "OWNER" | "MANAGER" | "SUPPORT";
}

/** What a request carries. */
export interface AppEnv {
  Bindings: Partial<HttpBindings>;
  Variables: {
    /** The services of the store, with the settings of the moment. */
    features: Features;
    /** Reads the settings again first, in case another server has just changed them. */
    latest: () => Promise<Features>;
    /** Only behind `/admin/`. */
    operator: SignedInOperator;
    /** Only where a customer must be signed in. */
    customer: CustomerRecord;
    /** Only where an affiliate must be signed in. */
    affiliateId: string;
    /** What the log of the operators says of a change, when the names of its fields are not enough. */
    changes: string[] | undefined;
  };
}

export type App = Hono<AppEnv>;
export type Request = Context<AppEnv>;

/** @returns Where a feature adds its routes. */
export const newApp = (): App => new Hono<AppEnv>();

/** Shortest and longest texts accepted from a public form. */
export const shortText = z.string().trim().min(1).max(200);
export const longText = z.string().trim().min(1).max(5000);
export const emailText = z.email().max(254);
export const idText = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const tokenText = z.string().min(20).max(1000);
const optionalText = z
  .string()
  .trim()
  .max(200)
  .nullish()
  .transform((text) => text || null);
/** An address, as every form of the store sends it. */
export const addressSchema = z.object({
  first_name: shortText,
  last_name: shortText,
  address_1: shortText,
  address_2: optionalText,
  postal_code: z.string().trim().min(1).max(20),
  city: shortText,
  province: optionalText,
  country_code: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .transform((code) => code.toLowerCase()),
  phone: z
    .string()
    .trim()
    .max(40)
    .nullish()
    .transform((text) => text || null),
});
/** The character zero, in JSON. PostgreSQL keeps no text that has it, and nobody types it. */
const ZERO_IN_JSON = /(?<!\\)(?:\\\\)*\\u0000/;
/** The page of a list, as the address of a request gives it. */
export const pageQuery = z.object({
  q: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(20),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

/**
 * Check what a request sends.
 *
 * @param schema What is accepted.
 * @param input What came.
 * @returns It, with the defaults.
 * @throws {StoreError} If it is not accepted. The message names the fields, never their values.
 */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const problems = result.error.issues.map(
    (issue) => `${issue.path.join(".") || "request"}: ${issue.code}`,
  );
  throw invalid(`Invalid request: ${problems.join("; ")}`);
}

/** @param c A request. @returns Its body. @throws {StoreError} If the database could not keep it. */
export async function textOf(c: Request): Promise<string> {
  const text = await c.req.text();
  if (ZERO_IN_JSON.test(text)) throw invalid("Invalid request: a character is not accepted");
  return text;
}

/**
 * Read the body of a request.
 *
 * @param c The request.
 * @param schema What is accepted.
 * @returns The body, with the defaults.
 * @throws {StoreError} If it is not JSON, or is not accepted.
 */
export async function readBody<T extends z.ZodType>(c: Request, schema: T): Promise<z.output<T>> {
  const text = await textOf(c);
  let input: unknown;
  try {
    input = text ? JSON.parse(text) : {};
  } catch {
    throw invalid("Invalid request: not JSON");
  }
  return parseInput(schema, input);
}

/** Refuse an address with the character zero, wherever it is. */
export const readableOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.url.includes("%00")) throw invalid("Invalid request: a character is not accepted");
  await next();
};

/** @param c A request. @param schema What its address may ask. @returns What it asks. */
export function readQuery<T extends z.ZodType>(c: Request, schema: T): z.output<T> {
  return parseInput(schema, c.req.query());
}

/** @param c A request. @param name A part of its address. @returns The id that is there. */
export function idOf(c: Request, name = "id"): string {
  return parseInput(idText, c.req.param(name));
}

/**
 * Get the address of whoever asks. In front of the store, one server adds it at the end of the
 * header; what comes before was written by the visitor.
 *
 * @param c A request.
 * @returns The address.
 */
export function ipOf(c: Request): string {
  const forwarded = c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim();
  return forwarded || c.env?.incoming?.socket.remoteAddress || "";
}

/** @param c A request. @returns Where it comes from, as the log of the sign-ins keeps it. */
export function originOf(c: Request): { ip: string; device?: string } {
  return { ip: ipOf(c), device: c.req.header("user-agent") };
}

/** @param c A request. @returns The language that it asks for, if the store has it. */
export function localeOf(c: Request): string {
  const { config } = c.var.features;
  const asked = c.req.query("locale");
  return asked && config.locales.includes(asked) ? asked : config.defaultLocale;
}

/**
 * Read a CSV that an operator sends.
 *
 * @param text The document.
 * @param columns The columns that it must have.
 * @returns One record per line.
 * @throws {StoreError} If it is not one.
 */
export function readCsv(text: string, columns: readonly string[]): Record<string, string>[] {
  try {
    return parseCsv(text, columns);
  } catch (error) {
    if (error instanceof CsvError) throw invalid(error.message);
    throw error;
  }
}

/** @param c A request. @param fileName The name of the file. @param rows Its lines. @returns The file. */
export function sendCsv(
  c: Request,
  fileName: string,
  rows: readonly Record<string, unknown>[],
): Response {
  return c.body(toCsv(Object.keys(rows[0] ?? {}), rows), 200, {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="${fileName}"`,
  });
}

/** @param c A request. @param fileName The name of the file. @param pdf What it holds. @returns The file. */
export function sendPdf(c: Request, fileName: string, pdf: Buffer): Response {
  return c.body(new Uint8Array(pdf), 200, {
    "content-type": "application/pdf",
    "content-disposition": `inline; filename="${fileName}"`,
    "cache-control": "no-store",
  });
}
