import type { Default } from "../platform/database.js";

/** Someone who bought, or who has an account. */
export interface CustomerTable {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  locale: string | null;
  has_account: Default<boolean>;
  subject_id: string | null;
  marketing_opt_in: boolean | null;
  marketing_opted_at: Date | null;
  marketing_policy_version: string | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
  deleted_at: Date | null;
}

/** The address book of a customer. */
export interface CustomerAddressTable {
  id: string;
  customer_id: string;
  first_name: string;
  last_name: string;
  company: string | null;
  address_1: string;
  address_2: string | null;
  postal_code: string;
  city: string;
  province: string | null;
  country_code: string;
  phone: string | null;
  is_default: Default<boolean>;
  created_at: Default<Date>;
  updated_at: Default<Date>;
  deleted_at: Date | null;
}
