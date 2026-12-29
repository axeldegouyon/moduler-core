import type { Default } from "../platform/database.js";

/** A place that holds stock: a warehouse, or a supplier. */
export interface StockLocationTable {
  id: string;
  name: string;
  supplier_id: string | null;
  is_active: Default<boolean>;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** What a place holds of a variant. */
export interface StockLevelTable {
  variant_id: string;
  location_id: string;
  on_hand: number | null;
  reserved: Default<number>;
  updated_at: Default<Date>;
}

/** What an order line keeps of a stock until it is shipped. */
export interface StockReservationTable {
  order_line_id: string;
  variant_id: string;
  location_id: string;
  quantity: number;
}
