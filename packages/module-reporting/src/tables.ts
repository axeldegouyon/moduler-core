import type { Default } from "@moduler/sdk/feature";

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
export interface DayNoteTable {
  day: string;
  cause: string;
  updated_by: string;
  updated_at: Default<Date>;
}

/** The tables of the module. */
export interface ReportingTables {
  ad_spend_day: AdSpendDayTable;
  day_note: DayNoteTable;
}
