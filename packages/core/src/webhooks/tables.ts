import type { Default } from "../platform/database.js";

/** An address that receives the events. */
export interface WebhookEndpointTable {
  id: string;
  url: string;
  event_types: string[];
  purpose: "OPERATIONS" | "MARKETING";
  secret_encrypted: string;
  is_active: Default<boolean>;
  consecutive_failures: Default<number>;
  updated_by: string;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** A call that was received, to read it once. */
export interface InboundWebhookTable {
  source: string;
  external_event_id: string;
  received_at: Default<Date>;
  processed_at: Date | null;
}
