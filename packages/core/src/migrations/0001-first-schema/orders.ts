/** Carts, payments, orders and what follows them. */
export const orders = `
create sequence order_number;

create table "order" (
  id text primary key,
  number integer not null unique default nextval('order_number'),
  status text not null default 'OPEN' check (status in ('OPEN', 'CANCELLED')),
  source text not null default 'STORE' check (source in ('STORE', 'OPERATOR', 'SUBSCRIPTION')),
  customer_id text references customer,
  email text not null check (email = lower(email)),
  locale text not null,
  region_id text not null,
  currency_code text not null,
  subject_id text not null,
  user_agent text,
  item_total numeric(14, 3) not null,
  discount_total numeric(14, 3) not null,
  shipping_total numeric(14, 3) not null,
  tax_total numeric(14, 3) not null,
  total numeric(14, 3) not null check (total >= 0),
  affiliate_id text references affiliate,
  affiliate_source text check (affiliate_source in ('CODE', 'LINK')),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by text
);
alter sequence order_number owned by "order".number;
create index on "order" (created_at desc);
create index on "order" (customer_id, created_at desc);
create index on "order" (email);
create index on "order" (affiliate_id) where affiliate_id is not null;
create index on "order" (updated_at);

create table order_address (
  order_id text not null references "order" on delete cascade,
  kind text not null check (kind in ('SHIPPING', 'BILLING')),
  first_name text not null,
  last_name text not null,
  company text,
  address_1 text not null,
  address_2 text,
  postal_code text not null,
  city text not null,
  province text,
  country_code text not null,
  phone text,
  primary key (order_id, kind)
);

create table order_line (
  id text primary key,
  order_id text not null references "order" on delete cascade,
  position integer not null,
  product_id text references product on delete set null,
  variant_id text references variant on delete set null,
  title text not null,
  variant_title text,
  sku text,
  image_url text,
  weight_g integer,
  components jsonb not null default '[]',
  quantity integer not null check (quantity > 0),
  current_quantity integer not null check (current_quantity >= 0),
  interval_days integer,
  unit_price numeric(14, 3) not null,
  discount_total numeric(14, 3) not null default 0,
  vat_rate numeric(6, 3) not null,
  tax_total numeric(14, 3) not null,
  total numeric(14, 3) not null check (total >= 0)
);
create index on order_line (order_id);
create index on order_line (product_id);
create index on order_line (variant_id);
comment on column order_line.quantity is 'What was bought; current_quantity follows the changes';

create table order_shipping (
  id text primary key,
  order_id text not null references "order" on delete cascade,
  shipping_method_id text references shipping_method on delete set null,
  method_code text not null,
  name text not null,
  amount numeric(14, 3) not null,
  discount_total numeric(14, 3) not null default 0,
  vat_rate numeric(6, 3) not null,
  tax_total numeric(14, 3) not null,
  total numeric(14, 3) not null check (total >= 0),
  cost numeric(14, 3),
  estimated_from date,
  estimated_to date
);
create index on order_shipping (order_id);

create table order_discount (
  id text primary key,
  order_id text not null references "order" on delete cascade,
  promotion_id text references promotion on delete set null,
  promotion_code_id text references promotion_code on delete set null,
  name text not null,
  code text,
  amount numeric(14, 3) not null
);
create index on order_discount (order_id);
create index on order_discount (promotion_id);
create index on order_discount (promotion_code_id);

create table cart (
  id text primary key,
  kind text not null default 'STORE' check (kind in ('STORE', 'ONE_CLICK', 'RENEWAL', 'OPERATOR')),
  region_id text not null,
  currency_code text not null,
  locale text not null,
  customer_id text references customer on delete set null,
  email text check (email = lower(email)),
  shipping_address jsonb,
  billing_address jsonb,
  shipping_method_id text references shipping_method on delete set null,
  promotion_code_id text references promotion_code on delete set null,
  affiliate_id text references affiliate on delete set null,
  affiliate_source text check (affiliate_source in ('CODE', 'LINK')),
  subject_id text,
  user_agent text,
  mandate_text text,
  mandate_version text,
  mandate_at timestamptz,
  created_by text,
  order_id text unique references "order" on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on cart (updated_at) where order_id is null;
create index on cart (customer_id);
create index on cart (email) where order_id is null;
create index on cart (promotion_code_id) where promotion_code_id is not null;

create table cart_line (
  id text primary key,
  cart_id text not null references cart on delete cascade,
  variant_id text not null references variant on delete cascade,
  quantity integer not null check (quantity between 1 and 10000),
  unit_price numeric(14, 3),
  interval_days integer check (interval_days > 0),
  created_at timestamptz not null default now(),
  unique nulls not distinct (cart_id, variant_id, interval_days)
);
create index on cart_line (variant_id);
comment on column cart_line.unit_price is 'Set when the price was agreed before, as for a renewal';

create table payment (
  id text primary key,
  cart_id text references cart on delete set null,
  order_id text references "order" on delete cascade,
  provider text not null,
  provider_ref text,
  capture_ref text,
  card_ref text,
  saves_card boolean not null default false,
  status text not null check (status in
    ('WAITING', 'PENDING', 'HELD', 'PAID', 'REFUSED', 'CANCELLED')),
  amount numeric(14, 3) not null check (amount >= 0),
  refunded numeric(14, 3) not null default 0,
  currency_code text not null,
  refusal text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  held_at timestamptz,
  paid_at timestamptz,
  cancelled_at timestamptz,
  check (refunded between 0 and amount)
);
create unique index on payment (provider, provider_ref) where provider_ref is not null;
create index on payment (provider, capture_ref) where capture_ref is not null;
comment on column payment.capture_ref is
  'The money that was taken, when the provider gives it another id: a dispute names it';
create index on payment (cart_id);
create index on payment (order_id);
create index on payment (created_at) where status in ('WAITING', 'PENDING', 'HELD');
create index on payment (created_at) where order_id is null;

create table payment_customer (
  customer_id text not null references customer on delete cascade,
  provider text not null,
  provider_ref text not null,
  primary key (customer_id, provider)
);

create table order_change (
  id text primary key,
  order_id text not null references "order" on delete cascade,
  kind text not null check (kind in ('CANCELLATION', 'RETURN', 'EDIT', 'EXCHANGE', 'CLAIM')),
  status text not null check (status in ('REQUESTED', 'CONFIRMED', 'CANCELLED')),
  note text,
  difference numeric(14, 3) not null default 0,
  created_by text,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create index on order_change (order_id);
comment on column order_change.difference is 'What the customer owes (positive) or gets back';

create table order_change_line (
  order_change_id text not null references order_change on delete cascade,
  order_line_id text not null references order_line on delete cascade,
  quantity integer not null check (quantity <> 0),
  primary key (order_change_id, order_line_id)
);
create index on order_change_line (order_line_id);
comment on column order_change_line.quantity is 'Added to the current quantity of the line';

create table withdrawal_statement (
  id text primary key,
  order_id text not null references "order" on delete cascade,
  customer_name text not null,
  confirmation_email text not null,
  submitted_at timestamptz not null,
  acknowledged_at timestamptz
);
create index on withdrawal_statement (order_id);

create table withdrawal_statement_line (
  withdrawal_statement_id text not null references withdrawal_statement on delete cascade,
  order_line_id text not null references order_line on delete cascade,
  quantity integer not null check (quantity > 0),
  primary key (withdrawal_statement_id, order_line_id)
);
create index on withdrawal_statement_line (order_line_id);

create table return (
  id text primary key,
  order_id text not null references "order" on delete cascade,
  order_change_id text not null references order_change on delete cascade,
  withdrawal_statement_id text references withdrawal_statement on delete set null,
  status text not null default 'REQUESTED'
    check (status in ('REQUESTED', 'RECEIVED', 'CANCELLED')),
  instructions text,
  created_at timestamptz not null default now(),
  received_at timestamptz
);
create index on return (order_id);
create index on return (order_change_id);
create index on return (withdrawal_statement_id);

create table return_line (
  return_id text not null references return on delete cascade,
  order_line_id text not null references order_line on delete cascade,
  quantity integer not null check (quantity > 0),
  received_quantity integer not null default 0 check (received_quantity >= 0),
  primary key (return_id, order_line_id)
);
create index on return_line (order_line_id);

create table refund (
  id text primary key,
  order_id text not null references "order" on delete cascade,
  payment_id text not null references payment on delete cascade,
  return_id text references return on delete set null,
  amount numeric(14, 3) not null check (amount > 0),
  currency_code text not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'DONE', 'FAILED')),
  note text,
  provider_ref text,
  idempotency_key text not null unique,
  created_by text,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index on refund (order_id);
create index on refund (payment_id);
create index on refund (created_at);
create index on refund (return_id);

create table payment_dispute (
  id text primary key,
  provider text not null,
  provider_ref text not null,
  payment_id text references payment on delete set null,
  order_id text references "order" on delete cascade,
  amount numeric(14, 3) not null,
  currency_code text not null,
  reason text not null,
  status text not null check (status in ('OPEN', 'UNDER_REVIEW', 'WON', 'LOST')),
  due_by timestamptz,
  opened_at timestamptz not null,
  closed_at timestamptz,
  reported_at timestamptz not null,
  closed_by text,
  created_at timestamptz not null default now(),
  unique (provider, provider_ref)
);
create index on payment_dispute (order_id);
create index on payment_dispute (payment_id);
create index on payment_dispute (status, due_by);

create table stock_reservation (
  order_line_id text not null references order_line on delete cascade,
  variant_id text not null references variant on delete cascade,
  location_id text not null references stock_location on delete cascade,
  quantity integer not null check (quantity > 0),
  primary key (order_line_id, variant_id, location_id)
);
create index on stock_reservation (variant_id, location_id);
create index on stock_reservation (location_id);

create table supplier_order (
  id text primary key,
  order_id text not null unique references "order" on delete cascade,
  supplier_id text references supplier,
  shipping_method_id text references shipping_method on delete set null,
  handoff_status text not null default 'UNROUTED' check (handoff_status in
    ('UNROUTED', 'PENDING', 'SUBMITTED', 'IN_MANUAL_QUEUE', 'BY_HAND', 'CANCELLED')),
  stage text check (stage in ('RECEIVED', 'PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELLED')),
  supplier_stage text
    check (supplier_stage in ('RECEIVED', 'PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELLED')),
  on_hold boolean not null default false,
  hold_reason text,
  shipping_cost numeric(14, 3),
  currency_code text,
  estimated_delivery_from date,
  estimated_delivery_to date,
  planned_delivery_at timestamptz,
  idempotency_key text not null unique,
  supplier_ref text,
  sending_since timestamptz,
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  last_error text,
  submitted_at timestamptz,
  alerted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on supplier_order (handoff_status, next_attempt_at);
create index on supplier_order (stage, updated_at);
create index on supplier_order (supplier_id, supplier_ref);
create index on supplier_order (shipping_method_id);

create table supplier_order_line (
  id text primary key,
  supplier_order_id text not null references supplier_order on delete cascade,
  order_line_id text not null references order_line on delete cascade,
  supplier_product_id text references supplier_product on delete set null,
  supplier_sku text not null,
  quantity integer not null check (quantity > 0),
  unit_cost numeric(14, 3) not null,
  currency_code text not null,
  unique (supplier_order_id, order_line_id, supplier_sku)
);
create index on supplier_order_line (order_line_id);
create index on supplier_order_line (supplier_product_id);

create table order_stage_event (
  id text primary key,
  supplier_order_id text not null references supplier_order on delete cascade,
  stage text not null
    check (stage in ('RECEIVED', 'PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELLED')),
  supplier_status text,
  source text not null check (source in ('callback', 'poll', 'operator', 'store')),
  recorded_by text,
  occurred_at timestamptz not null
);
create index on order_stage_event (supplier_order_id, occurred_at);
create index on order_stage_event (occurred_at) where stage = 'DELIVERED';

create table shipment (
  id text primary key,
  supplier_order_id text not null references supplier_order on delete cascade,
  carrier text not null,
  tracking_number text not null,
  tracking_url text,
  shipped_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  unique (supplier_order_id, tracking_number)
);

create table shipment_line (
  shipment_id text not null references shipment on delete cascade,
  order_line_id text not null references order_line on delete cascade,
  quantity integer not null check (quantity > 0),
  primary key (shipment_id, order_line_id)
);
create index on shipment_line (order_line_id);

create table invoice_series (
  type text not null check (type in ('INVOICE', 'CREDIT_NOTE')),
  year integer not null,
  last_sequence integer not null,
  primary key (type, year)
);

create table invoice (
  id text primary key,
  type text not null check (type in ('INVOICE', 'CREDIT_NOTE')),
  year integer not null,
  sequence integer not null,
  number text not null unique,
  issued_on date not null,
  order_id text not null references "order" on delete cascade,
  source text not null unique,
  reason text not null check (reason in ('ORDER', 'REFUND', 'CANCELLATION', 'CORRECTION')),
  corrected_id text references invoice,
  currency_code text not null,
  country_code text not null,
  total numeric(14, 3) not null,
  content jsonb not null,
  issued_by text,
  created_at timestamptz not null default now(),
  unique (type, year, sequence)
);
create index on invoice (order_id);
create index on invoice (issued_on);
create index on invoice (corrected_id);
create trigger invoice_append_only before update on invoice
  for each row execute function moduler_refuse_update();
-- An invoice leaves with its order, when the law no longer asks to keep both. Alone, it would leave
-- a gap in the numbers.
create function moduler_keep_invoice() returns trigger language plpgsql as $$
begin
  if exists (select 1 from "order" where id = old.order_id) then
    raise exception 'An invoice cannot be deleted without its order';
  end if;
  return old;
end $$;
create trigger invoice_kept before delete on invoice
  for each row execute function moduler_keep_invoice();

create table invoice_vat_line (
  invoice_id text not null references invoice on delete cascade,
  rate numeric(6, 3) not null,
  net_amount numeric(14, 3) not null,
  vat_amount numeric(14, 3) not null,
  primary key (invoice_id, rate)
);
create trigger invoice_vat_line_append_only before update on invoice_vat_line
  for each row execute function moduler_refuse_update();
`;
