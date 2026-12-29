import type { Default, Json } from "../platform/database.js";

/** What happened to a customer or to an order. */
export interface EventOutboxTable {
  id: string;
  name: string;
  schema_version: number;
  subject_id: string;
  customer_id: string | null;
  properties: Json<Record<string, unknown>>;
  user_agent: string | null;
  occurred_at: Date;
}

/** An event for one receiver. */
export interface EventDeliveryTable {
  id: string;
  event_id: string;
  sink: string;
  endpoint_id: string | null;
  module_key: string | null;
  status: Default<"PENDING" | "SENT" | "SKIPPED_NO_CONSENT" | "SKIPPED_NO_EMAIL" | "FAILED">;
  attempts: Default<number>;
  response_code: number | null;
  sent_at: Date | null;
  created_at: Default<Date>;
}

/** What a visitor did. Divided by day. */
export interface BrowsingEventTable {
  id: string;
  name: string;
  subject_id: string;
  product_id: string | null;
  properties: Json<Record<string, unknown>>;
  occurred_at: Date;
}
