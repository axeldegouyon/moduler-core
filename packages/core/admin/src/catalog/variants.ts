import type { Product, Variant } from "../server";

/** A variant, as the server takes it. What is not said is kept. */
export interface VariantInput {
  id?: string;
  sku: string | null;
  title?: string;
  translations?: Record<string, string>;
  weight_g: number | null;
  options: Record<string, string>;
  prices?: { currency_code: string; min_quantity: number; amount: number }[];
  components?: { variant_id: string; quantity: number }[];
  /** Null when it is never out of stock. */
  stock?: number | null;
}

/** A word and its translations, with the one that it replaces. */
interface Renamed {
  from?: string;
  translations: Record<string, string>;
}

/** An option as someone types it. */
export interface TypedOption extends Renamed {
  title: string;
  values: (Renamed & { value: string })[];
}

/** @param variant A variant. @returns It as the server takes it, unchanged. */
export function inputOf({ id, sku, title, weight_g, options }: Variant): VariantInput {
  const hasOptions = Object.keys(options).length > 0;
  // One that has options is named after them.
  return { id, sku, weight_g, options, ...(!hasOptions && { title }) };
}

/** @param options The options of a product. @returns Every way to choose one value of each. */
function combinations(options: readonly TypedOption[]): Record<string, string>[] {
  return options.reduce<Record<string, string>[]>(
    (all, { title, values }) =>
      all.flatMap((chosen) => values.map(({ value }) => ({ ...chosen, [title]: value }))),
    [{}],
  );
}

/** @param options The options. @param chosen A choice of each. @returns What tells two choices apart. */
const keyOf = (options: readonly TypedOption[], chosen: Readonly<Record<string, string>>): string =>
  JSON.stringify(options.map(({ title }) => chosen[title]));

/**
 * Give the variants of a product other options. A value that is renamed keeps its variants; one that
 * is gone takes them away. When an option is gone, the first of the variants that become the same
 * is kept. A new option gives its first value to those that are there.
 *
 * @param product The product, as it is.
 * @param options The options it should have.
 * @param isComplete Whether to create a variant for every choice that has none.
 * @returns What the server takes.
 */
export function withOptions(
  { variants }: Pick<Product, "variants">,
  options: readonly TypedOption[],
  isComplete: boolean,
): VariantInput[] {
  const kept = new Map<string, VariantInput>();
  for (const variant of variants) {
    const chosen = options.map(({ from, title, values }) => {
      const before = from === undefined ? undefined : variant.options[from];
      const value = before === undefined ? values[0] : values.find((one) => one.from === before);
      return [title, value?.value] as const;
    });
    if (chosen.some(([, value]) => value === undefined)) continue;
    const next = Object.fromEntries(chosen) as Record<string, string>;
    const key = keyOf(options, next);
    if (!kept.has(key)) kept.set(key, { ...inputOf(variant), title: undefined, options: next });
  }
  const model = variants[0];
  for (const chosen of isComplete || kept.size === 0 ? combinations(options) : []) {
    const key = keyOf(options, chosen);
    if (kept.has(key)) continue;
    kept.set(key, {
      ...{ sku: null, weight_g: model?.weight_g ?? null, options: chosen },
      prices: model?.prices.map(({ currency_code, min_quantity, amount }) => ({
        ...{ currency_code, min_quantity, amount },
      })),
    });
  }
  const order = new Map(combinations(options).map((one, index) => [keyOf(options, one), index]));
  return [...kept]
    .sort(([a], [b]) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
    .map(([, variant]) => variant);
}
