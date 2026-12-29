const DAY_MS = 86_400_000;
/** How long before a sale the EU looks for the lowest price (Directive 98/6/EC, article 6a). */
const REFERENCE_DAYS = 30;

/** What a variant cost from a moment on. */
export interface PriceChange {
  changed_at: Date;
  amount: number;
  on_sale: boolean;
}

/**
 * Find the lowest price of the 30 days before a sale, which must be shown beside its price.
 *
 * @param history Every change of the price, in any order.
 * @returns The price, or null when there is no sale now, or nothing before it.
 */
export function lowestPriorPrice(history: readonly PriceChange[]): number | null {
  const changes = [...history].sort((a, b) => a.changed_at.getTime() - b.changed_at.getTime());
  const before = changes.findLastIndex((change) => !change.on_sale);
  // Nothing after it: there is no sale. Below zero: nothing is known before the sale.
  if (before < 0 || before === changes.length - 1) return null;
  const since = changes[before + 1]!.changed_at.getTime() - REFERENCE_DAYS * DAY_MS;
  // The price that the period starts with was set before it.
  const first = changes.findLastIndex((change) => change.changed_at.getTime() <= since);
  return Math.min(...changes.slice(Math.max(first, 0), before + 1).map(({ amount }) => amount));
}
