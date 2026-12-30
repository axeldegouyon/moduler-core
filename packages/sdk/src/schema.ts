import { z } from "zod";

/** A text that says something. */
export const text = z.string().trim().min(1);
/** The path of a picture, from the folder of the file that names it. */
export const imagePath = z
  .string()
  .regex(
    /^(?!.*\.\.)[\w-][\w./-]*\.(avif|gif|jpe?g|png|webp)$/i,
    "must be an address, or the path of a picture next to the file",
  );

/** The parts of a Zod schema that say what a value is. */
interface SchemaDefinition {
  type: string;
  innerType?: z.ZodType;
  shape?: Record<string, z.ZodType>;
  element?: z.ZodType;
  items?: z.ZodType[];
  /** The values of an enum. */
  entries?: Record<string, string>;
}

declare module "zod" {
  interface GlobalMeta {
    /** How a form asks for the value, when its type does not say it: `z.number().meta({ field })`. */
    field?: FieldType;
  }
}

/** One value of a schema, however deep it is. */
interface SchemaLeaf {
  path: readonly string[];
  definition: SchemaDefinition;
  /** How a form asks for it, when the schema says so. */
  field: FieldType | undefined;
  /** Whether it can be left out without getting a default. */
  isOptional: boolean;
  /** What it gets when it is left out, if anything. */
  initial: unknown;
}

const WRAPPERS = new Set(["optional", "default", "prefault", "nullable", "readonly"]);

/** @param schema A schema. @returns How Zod describes it. */
function rawDefinition(schema: z.ZodType): SchemaDefinition {
  return (schema as unknown as { def: SchemaDefinition }).def;
}

/** @param schema A schema. @returns It, without what makes it optional. */
function unwrap(schema: z.ZodType): z.ZodType {
  const { type, innerType } = rawDefinition(schema);
  return WRAPPERS.has(type) ? unwrap(innerType!) : schema;
}

/** @param schema A schema. @returns Its definition, without what makes it optional. */
const definitionOf = (schema: z.ZodType): SchemaDefinition => rawDefinition(unwrap(schema));

/**
 * List the values of a schema. An object is one value per key; anything else is a single value.
 *
 * @param schema The schema of an object.
 * @param path Where the object is.
 * @returns The values, in the order of the schema.
 */
function listLeaves(schema: z.ZodType, path: readonly string[] = []): SchemaLeaf[] {
  const definition = definitionOf(schema);
  if (definition.type !== "object") {
    const isOptional = rawDefinition(schema).type === "optional";
    const { field } = unwrap(schema).meta() ?? {};
    return [{ path, definition, field, isOptional, initial: schema.safeParse(undefined).data }];
  }
  return Object.entries(definition.shape!).flatMap(([key, value]) =>
    listLeaves(value, [...path, key]),
  );
}

/**
 * Put a value in an object, and create the objects on the way to it.
 *
 * @param target The object, which changes.
 * @param path Where the value goes. It must come from a schema, never from a request.
 * @param value The value.
 */
export function setAt(
  target: Record<string, unknown>,
  path: readonly string[],
  value: unknown,
): void {
  let parent = target;
  for (const key of path.slice(0, -1)) {
    parent = (parent[key] ??= {}) as Record<string, unknown>;
  }
  parent[path.at(-1)!] = value;
}

/**
 * How a value is typed in: `amounts` is one amount per currency, `factors` one plain number per
 * currency or per country.
 */
export type FieldType =
  | "text"
  | "number"
  | "boolean"
  | "choice"
  | "numbers"
  | "choices"
  | "amounts"
  | "factors"
  | "shippingPrice";

/** A value that an operator types in. */
export interface SchemaField {
  /** Its path, such as `returns.windowDays`. */
  key: string;
  type: FieldType;
  /** The values it accepts, when they are a list, or what `factors` are asked for. */
  options?: readonly string[];
  /** Whether it can be left empty. */
  isOptional: boolean;
  /** What a new form shows, if anything. */
  default?: unknown;
}

const FIELD_TYPES: Readonly<Record<string, FieldType>> = {
  string: "text",
  number: "number",
  boolean: "boolean",
  enum: "choice",
  tuple: "numbers",
  array: "choices",
  record: "amounts",
  union: "shippingPrice",
};

/**
 * Describe the values of a schema, so that a form can ask for them.
 *
 * @param schema The schema of an object.
 * @returns One field per value, in the order of the schema.
 */
export function describeFields(schema: z.ZodType): SchemaField[] {
  return listLeaves(schema).map(({ path, definition, field, isOptional, initial }) => {
    const options =
      definition.entries ?? (definition.element && definitionOf(definition.element).entries);
    return {
      key: path.join("."),
      // Any other format, such as an address, is written as a text.
      type: field ?? FIELD_TYPES[definition.type] ?? "text",
      ...(options && { options: Object.values(options) }),
      isOptional,
      ...(initial !== undefined && { default: initial }),
    };
  });
}
