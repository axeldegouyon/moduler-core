/** What a bundle held on the day it was bought, for one bundle. */
export interface LineComponent {
  variant_id: string;
  sku: string | null;
  quantity: number;
}

/** A line, for what leaves the shelf. */
export interface ShippedLine {
  id: string;
  variant_id: string | null;
  sku: string | null;
  quantity: number;
  components: readonly LineComponent[];
}

/** What has to be taken from a shelf for a line. */
export interface LinePart {
  order_line_id: string;
  variant_id: string;
  sku: string | null;
  quantity: number;
}

/**
 * List what an order takes from the shelves. A bundle is made of its parts, as it was bought.
 *
 * @param lines The lines.
 * @returns One entry per line and variant. A variant that was deleted since has none.
 */
export function partsOf(lines: readonly ShippedLine[]): LinePart[] {
  return lines.flatMap(({ id, variant_id, sku, quantity, components }): LinePart[] => {
    if (components.length > 0) {
      return components.map((part) => ({
        ...{ order_line_id: id, variant_id: part.variant_id, sku: part.sku },
        quantity: part.quantity * quantity,
      }));
    }
    return variant_id ? [{ order_line_id: id, variant_id, sku, quantity }] : [];
  });
}
