import type { Choices } from "@moduler/contracts/shop";
import type { Address } from "../platform/address.js";
import type { Default, DefaultJson, NullableJson } from "../platform/database.js";

/** A cart. It becomes one order at most. */
export interface CartTable {
  id: string;
  /** `STORE`, `ONE_CLICK`, `OPERATOR`, or the name of the module that made it. */
  kind: Default<string>;
  region_id: string;
  currency_code: string;
  locale: string;
  customer_id: string | null;
  email: string | null;
  shipping_address: NullableJson<Address>;
  billing_address: NullableJson<Address>;
  shipping_method_id: string | null;
  code: string | null;
  choices: DefaultJson<Choices>;
  subject_id: string | null;
  user_agent: string | null;
  created_by: string | null;
  order_id: string | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** A line of a cart. */
export interface CartLineTable {
  id: string;
  cart_id: string;
  variant_id: string;
  quantity: number;
  unit_price: number | null;
  choices: DefaultJson<Choices>;
  created_at: Default<Date>;
}
