import type { FulfilmentStage } from "@moduler/contracts";
import type { Choices } from "@moduler/contracts/shop";
import type { LineComponent } from "../catalog/index.js";
import type { Default, DefaultJson } from "../platform/database.js";

/** An order. Its amounts never change: the changes are beside them. */
export interface OrderTable {
  id: string;
  number: Default<number>;
  status: Default<"OPEN" | "CANCELLED">;
  /** `STORE`, `OPERATOR`, or the name of the module that placed it. */
  source: Default<string>;
  customer_id: string | null;
  email: string;
  locale: string;
  region_id: string;
  currency_code: string;
  subject_id: string;
  user_agent: string | null;
  item_total: number;
  discount_total: number;
  shipping_total: number;
  tax_total: number;
  total: number;
  created_by: string | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
  cancelled_at: Date | null;
  cancelled_by: string | null;
}

/** Where an order goes, and who pays. Erased apart from the amounts. */
export interface OrderAddressTable {
  order_id: string;
  kind: "SHIPPING" | "BILLING";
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
}

/** What was bought, copied from the catalog of that day. */
export interface OrderLineTable {
  id: string;
  order_id: string;
  position: number;
  product_id: string | null;
  variant_id: string | null;
  /** The module that sells it. */
  kind: string;
  title: string;
  variant_title: string | null;
  sku: string | null;
  image_url: string | null;
  components: DefaultJson<LineComponent[]>;
  quantity: number;
  current_quantity: number;
  choices: DefaultJson<Choices>;
  unit_price: number;
  discount_total: Default<number>;
  vat_rate: number;
  tax_total: number;
  total: number;
}

/** How an order is shipped, and its price. */
export interface OrderShippingTable {
  id: string;
  order_id: string;
  shipping_method_id: string | null;
  method_code: string;
  name: string;
  amount: number;
  discount_total: Default<number>;
  vat_rate: number;
  tax_total: number;
  total: number;
  cost: number | null;
  estimated_from: string | null;
  estimated_to: string | null;
}

/** What an offer of a module took off. */
export interface OrderDiscountTable {
  id: string;
  order_id: string;
  /** The module. */
  source: string;
  /** The id of the offer in the module. */
  source_id: string;
  name: string;
  code: string | null;
  amount: number;
}

/** Who changed an order, when and why. */
export interface OrderChangeTable {
  id: string;
  order_id: string;
  kind: "CANCELLATION" | "RETURN" | "EDIT" | "EXCHANGE" | "CLAIM";
  status: "REQUESTED" | "CONFIRMED" | "CANCELLED";
  note: string | null;
  difference: Default<number>;
  created_by: string | null;
  created_at: Default<Date>;
  confirmed_at: Date | null;
}

/** What a change adds to a line, or takes from it. */
export interface OrderChangeLineTable {
  order_change_id: string;
  order_line_id: string;
  quantity: number;
}

/** The part of an order that one module takes care of: its products of one kind. */
export interface FulfilmentTable {
  id: string;
  order_id: string;
  /** The module. */
  kind: string;
  stage: FulfilmentStage | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** A step that a part of an order reached. */
export interface FulfilmentEventTable {
  id: string;
  fulfilment_id: string;
  stage: FulfilmentStage;
  /** `store`, `operator`, or a word of the module. */
  source: string;
  note: string | null;
  recorded_by: string | null;
  occurred_at: Date;
}

/** What a customer declared when they withdrew: it is a proof. */
export interface WithdrawalStatementTable {
  id: string;
  order_id: string;
  customer_name: string;
  confirmation_email: string;
  submitted_at: Date;
  acknowledged_at: Date | null;
  /** How they send it back, once a module said it. */
  instructions: string | null;
}

/** A line of a withdrawal. */
export interface WithdrawalStatementLineTable {
  withdrawal_statement_id: string;
  order_line_id: string;
  quantity: number;
}
