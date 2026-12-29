import type { Default, Json } from "../platform/database.js";

/** The words of an email that an operator changed. */
export interface EmailTextTable {
  template: string;
  locale: string;
  subject: string;
  body: string;
  action: string | null;
  updated_by: string;
  updated_at: Default<Date>;
}

/** An email, written once. */
export interface EmailLogTable {
  id: string;
  idempotency_key: string;
  template: string;
  recipient: string;
  locale: string;
  data: Json<Record<string, unknown>>;
  status: Default<"PENDING" | "SENT" | "FAILED">;
  last_error: string | null;
  created_at: Default<Date>;
  sent_at: Date | null;
}
