import type { Default, DefaultJson, NullableJson } from "../platform/database.js";

/** A setting that was changed in the admin. */
export interface StoreSettingTable {
  key: string;
  value: NullableJson<unknown>;
  updated_by: string | null;
  updated_at: Default<Date>;
}

/** The account of an installed module. */
export interface StoreModuleTable {
  key: string;
  is_active: Default<boolean>;
  settings: DefaultJson<Record<string, unknown>>;
  secrets: string | null;
  updated_by: string | null;
  updated_at: Default<Date>;
}
