import type { LineComponent } from "../catalog/index.js";
import type { Default, DefaultJson } from "../platform/database.js";

/** An order. Its amounts never change: the changes are beside them. */
export interface OrderTable {
  id: string;
  number: Default<number>;
  status: Default<"OPEN" | "CANCELLED">;
  source: Default<"STORE" | "OPERATOR" | "SUBSCRIPTION">;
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
  affiliate_id: string | null;
  affiliate_source: "CODE" | "LINK" | null;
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
  title: string;
  variant_title: string | null;
  sku: string | null;
  image_url: string | null;
  weight_g: number | null;
  components: DefaultJson<LineComponent[]>;
  quantity: number;
  current_quantity: number;
  interval_days: number | null;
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

/** What a promotion took off. */
export interface OrderDiscountTable {
  id: string;
  order_id: string;
  promotion_id: string | null;
  promotion_code_id: string | null;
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

/** What a customer sends back. */
export interface ReturnTable {
  id: string;
  order_id: string;
  order_change_id: string;
  withdrawal_statement_id: string | null;
  status: Default<"REQUESTED" | "RECEIVED" | "CANCELLED">;
  instructions: string | null;
  created_at: Default<Date>;
  received_at: Date | null;
}

/** A line of a return. */
export interface ReturnLineTable {
  return_id: string;
  order_line_id: string;
  quantity: number;
  received_quantity: Default<number>;
}

/** What a customer declared when they withdrew: it is a proof. */
export interface WithdrawalStatementTable {
  id: string;
  order_id: string;
  customer_name: string;
  confirmation_email: string;
  submitted_at: Date;
  acknowledged_at: Date | null;
}

/** A line of a withdrawal. */
export interface WithdrawalStatementLineTable {
  withdrawal_statement_id: string;
  order_line_id: string;
  quantity: number;
}
