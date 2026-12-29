import type { Default } from "../platform/database.js";

/** What a channel of advertising cost in a day. */
export interface AdSpendDayTable {
  day: string;
  channel: string;
  amount: number;
  currency_code: string;
  source: "manual" | "csv" | "api";
  updated_at: Default<Date>;
}

/** Why a day lost money. */
export interface PnlDayNoteTable {
  day: string;
  cause: string;
  updated_by: string;
  updated_at: Default<Date>;
}
