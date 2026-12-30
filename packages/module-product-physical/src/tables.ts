import type { Default, DefaultJson, OwnDb } from "@moduler/sdk/feature";
import type { FulfilmentStage } from "@moduler/sdk";

/** What a variant weighs. */
export interface VariantWeightTable {
  variant_id: string;
  weight_g: number;
}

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

/** Who ships the orders. */
export interface SupplierTable {
  id: string;
  name: string;
  adapter_key: string;
  ship_from_country: string;
  settings: DefaultJson<Record<string, unknown>>;
  secrets: string | null;
  is_active: Default<boolean>;
  created_at: Default<Date>;
  updated_at: Default<Date>;
  deleted_at: Date | null;
}

/** What a variant is for a supplier. */
export interface SupplierProductTable {
  id: string;
  supplier_id: string;
  variant_id: string;
  supplier_sku: string;
  unit_cost: number;
  currency_code: string;
  synced_at: Date | null;
}

/** A way to ship. */
export interface ShippingMethodTable {
  id: string;
  supplier_id: string;
  code: string;
  name: string;
  is_active: Default<boolean>;
  created_at: Default<Date>;
}

/** What a method costs to a country, by weight. */
export interface ShippingRateTable {
  id: string;
  shipping_method_id: string;
  country_code: string;
  weight_from_g: number;
  weight_to_g: number;
  cost_amount: number;
  currency_code: string;
  handling_days_min: number;
  handling_days_max: number;
  transit_days_min: number;
  transit_days_max: number;
  synced_at: Date;
}

/** The order at the supplier. Its stage is the one of the fulfilment, in the core. */
export interface SupplierOrderTable {
  id: string;
  order_id: string;
  supplier_id: string | null;
  shipping_method_id: string | null;
  handoff_status: Default<
    "UNROUTED" | "PENDING" | "SUBMITTED" | "IN_MANUAL_QUEUE" | "BY_HAND" | "CANCELLED"
  >;
  /** The last one that the supplier gave. An operator may have moved the order since. */
  supplier_stage: FulfilmentStage | null;
  /** When it was paid: before, nobody ships it. */
  released_at: Date | null;
  on_hold: Default<boolean>;
  hold_reason: string | null;
  shipping_cost: number | null;
  currency_code: string | null;
  planned_delivery_at: Date | null;
  idempotency_key: string;
  supplier_ref: string | null;
  /** Set while the order is on its way to the supplier: it cannot be cancelled at this instant. */
  sending_since: Date | null;
  attempts: Default<number>;
  next_attempt_at: Date | null;
  last_error: string | null;
  submitted_at: Date | null;
  alerted_at: Date | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** What a supplier ships for a line. */
export interface SupplierOrderLineTable {
  id: string;
  supplier_order_id: string;
  order_line_id: string;
  supplier_product_id: string | null;
  supplier_sku: string;
  quantity: number;
  unit_cost: number;
  currency_code: string;
}

/** A parcel. */
export interface ShipmentTable {
  id: string;
  supplier_order_id: string;
  carrier: string;
  tracking_number: string;
  tracking_url: string | null;
  shipped_at: Date | null;
  delivered_at: Date | null;
  created_at: Default<Date>;
}

/** What a customer sends back. */
export interface ReturnTable {
  id: string;
  order_id: string;
  /** What the core knows of it, with its money. */
  order_change_id: string;
  withdrawal_statement_id: string | null;
  status: Default<"REQUESTED" | "RECEIVED" | "CANCELLED">;
  instructions: string | null;
  created_at: Default<Date>;
  received_at: Date | null;
}

/** A line of a return. */
export interface ReturnLineTable {
  return_id: string;
  order_line_id: string;
  quantity: number;
  received_quantity: Default<number>;
}

/** The tables of the module. */
export interface PhysicalTables {
  variant_weight: VariantWeightTable;
  stock_location: StockLocationTable;
  stock_level: StockLevelTable;
  stock_reservation: StockReservationTable;
  supplier: SupplierTable;
  supplier_product: SupplierProductTable;
  shipping_method: ShippingMethodTable;
  shipping_rate: ShippingRateTable;
  supplier_order: SupplierOrderTable;
  supplier_order_line: SupplierOrderLineTable;
  shipment: ShipmentTable;
  return: ReturnTable;
  return_line: ReturnLineTable;
}

/** The database, or a transaction, with the tables of the module. */
export type PhysicalDb = OwnDb<PhysicalTables>;
