/** What a customer sees of a subscription. */
export interface ShownSubscription {
  id: string;
  status: "ACTIVE" | "PAUSED" | "CANCELLED";
  title: string;
  variant_id: string;
  quantity: number;
  interval_days: number;
  /** The intervals the store offers for this product now. */
  intervals_days: number[];
  next_renewal_on: string | null;
  /** The store no longer offers it: it ends after the next delivery. */
  is_last_delivery: boolean;
  amount: number;
  currency_code: string;
  shipping_address_id: string;
  card_id: string;
}
