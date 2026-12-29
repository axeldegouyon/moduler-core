import { describe, expect, it } from "vitest";
import type { Variant } from "../server";
import { type TypedOption, withOptions } from "./variants";

/** @param id Its id and SKU. @param options Its choices. @returns A variant. */
const variant = (id: string, options: Record<string, string>): Variant => ({
  ...{ id, sku: id, title: "Default", translations: {}, weight_g: 100, options },
  prices: [{ currency_code: "eur", min_quantity: 1, amount: 10 }],
  ...{ components: [], stock: 0, reserved: 0, available: 0 },
});
/** @param title Its name. @param values Its values. @param from The name that it had. @returns An option. */
const option = (title: string, values: (string | [string, string])[], from?: string) => ({
  ...{ title, translations: {}, ...(from && { from }) },
  values: values.map((one): TypedOption["values"][number] =>
    typeof one === "string"
      ? { value: one, translations: {} }
      : { from: one[0], value: one[1], translations: {} },
  ),
});

describe("withOptions", () => {
  it("creates a variant for each choice, and keeps the one that is there", () => {
    const options = [option("Size", ["S", "M"]), option("Colour", ["Red", "Blue"])];
    const variants = withOptions({ variants: [variant("a", {})] }, options, true);
    expect(variants.map((one) => [one.id, one.options])).toEqual([
      ["a", { Size: "S", Colour: "Red" }],
      [undefined, { Size: "S", Colour: "Blue" }],
      [undefined, { Size: "M", Colour: "Red" }],
      [undefined, { Size: "M", Colour: "Blue" }],
    ]);
    expect(variants[3]).toMatchObject({ sku: null, weight_g: 100, prices: [{ amount: 10 }] });
  });

  it("keeps the variants of what is renamed, and drops those of what is gone", () => {
    const variants = [variant("s", { Size: "S" }), variant("m", { Size: "M" })];
    const options = [option("Taille", [["S", "Petit"], "Grand"], "Size")];
    expect(withOptions({ variants }, options, false)).toEqual([
      { id: "s", sku: "s", title: undefined, weight_g: 100, options: { Taille: "Petit" } },
    ]);
  });

  it("keeps one of the variants that become the same", () => {
    const variants = [
      variant("red", { Size: "S", Colour: "Red" }),
      variant("blue", { Size: "S", Colour: "Blue" }),
    ];
    const options = [option("Size", [["S", "S"]], "Size")];
    expect(withOptions({ variants }, options, false).map(({ id }) => id)).toEqual(["red"]);
  });

  it("goes back to a product without options", () => {
    const [one, ...others] = withOptions({ variants: [variant("s", { Size: "S" })] }, [], false);
    expect(one).toMatchObject({ id: "s", options: {} });
    expect(others).toEqual([]);
  });
});
