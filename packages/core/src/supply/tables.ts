import type { Default, DefaultJson } from "../platform/database.js";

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

/** The order at the supplier. */
export interface SupplierOrderTable {
  id: string;
  order_id: string;
  supplier_id: string | null;
  shipping_method_id: string | null;
  handoff_status: Default<
    "UNROUTED" | "PENDING" | "SUBMITTED" | "IN_MANUAL_QUEUE" | "BY_HAND" | "CANCELLED"
  >;
  stage: "RECEIVED" | "PREPARING" | "SHIPPED" | "DELIVERED" | "CANCELLED" | null;
  supplier_stage: "RECEIVED" | "PREPARING" | "SHIPPED" | "DELIVERED" | "CANCELLED" | null;
  on_hold: Default<boolean>;
  hold_reason: string | null;
  shipping_cost: number | null;
  currency_code: string | null;
  estimated_delivery_from: string | null;
  estimated_delivery_to: string | null;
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

/** A step that an order reached. */
export interface OrderStageEventTable {
  id: string;
  supplier_order_id: string;
  stage: "RECEIVED" | "PREPARING" | "SHIPPED" | "DELIVERED" | "CANCELLED";
  supplier_status: string | null;
  source: "callback" | "poll" | "operator" | "store";
  recorded_by: string | null;
  occurred_at: Date;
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

/** What a parcel holds. */
export interface ShipmentLineTable {
  shipment_id: string;
  order_line_id: string;
  quantity: number;
}
