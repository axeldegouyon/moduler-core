import { defineScript } from "@moduler/sdk";

/** Adds the settings of the module, turned off, and its tables. */
export default defineScript(async ({ data, query }) => {
  await data.add();
  await query(`
    create table if not exists variant_weight (
      variant_id text primary key references variant on delete cascade,
      weight_g integer not null check (weight_g > 0)
    );

    create table if not exists supplier (
      id text primary key,
      name text not null,
      adapter_key text not null,
      ship_from_country text not null,
      settings jsonb not null default '{}',
      secrets text,
      is_active boolean not null default false,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      deleted_at timestamptz
    );
    create unique index if not exists supplier_active on supplier (is_active)
      where is_active and deleted_at is null;

    create table if not exists supplier_product (
      id text primary key,
      supplier_id text not null references supplier on delete cascade,
      variant_id text not null references variant on delete cascade,
      supplier_sku text not null,
      unit_cost numeric(14, 3) not null check (unit_cost >= 0),
      currency_code text not null,
      synced_at timestamptz,
      unique (supplier_id, variant_id)
    );
    create index if not exists supplier_product_variant on supplier_product (variant_id);
    create index if not exists supplier_product_sku on supplier_product (supplier_id, supplier_sku);

    create table if not exists shipping_method (
      id text primary key,
      supplier_id text not null references supplier on delete cascade,
      code text not null,
      name text not null,
      is_active boolean not null default true,
      created_at timestamptz not null default now(),
      unique (supplier_id, code)
    );

    create table if not exists shipping_rate (
      id text primary key,
      shipping_method_id text not null references shipping_method on delete cascade,
      country_code text not null,
      weight_from_g integer not null,
      weight_to_g integer not null,
      cost_amount numeric(14, 3) not null check (cost_amount >= 0),
      currency_code text not null,
      handling_days_min integer not null,
      handling_days_max integer not null,
      transit_days_min integer not null,
      transit_days_max integer not null,
      synced_at timestamptz not null,
      unique (shipping_method_id, country_code, weight_from_g),
      check (weight_to_g > weight_from_g)
    );
    create index if not exists shipping_rate_country on shipping_rate (country_code, currency_code);

    create table if not exists stock_location (
      id text primary key,
      name text not null,
      supplier_id text unique references supplier,
      is_active boolean not null default true,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table if not exists stock_level (
      variant_id text not null references variant on delete cascade,
      location_id text not null references stock_location on delete cascade,
      -- Null when it is never out of stock.
      on_hand integer check (on_hand >= 0),
      reserved integer not null default 0 check (reserved >= 0),
      updated_at timestamptz not null default now(),
      primary key (variant_id, location_id)
    ) with (fillfactor = 70);
    create index if not exists stock_level_location on stock_level (location_id);

    create table if not exists stock_reservation (
      order_line_id text not null references order_line on delete cascade,
      variant_id text not null references variant on delete cascade,
      location_id text not null references stock_location on delete cascade,
      quantity integer not null check (quantity > 0),
      primary key (order_line_id, variant_id, location_id)
    );
    create index if not exists stock_reservation_variant
      on stock_reservation (variant_id, location_id);
    create index if not exists stock_reservation_location on stock_reservation (location_id);

    create table if not exists supplier_order (
      id text primary key,
      order_id text not null unique references "order" on delete cascade,
      supplier_id text references supplier,
      shipping_method_id text references shipping_method on delete set null,
      handoff_status text not null default 'UNROUTED' check (handoff_status in
        ('UNROUTED', 'PENDING', 'SUBMITTED', 'IN_MANUAL_QUEUE', 'BY_HAND', 'CANCELLED')),
      supplier_stage text check (supplier_stage in
        ('RECEIVED', 'PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELLED')),
      released_at timestamptz,
      on_hold boolean not null default false,
      hold_reason text,
      shipping_cost numeric(14, 3),
      currency_code text,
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
    create index if not exists supplier_order_status
      on supplier_order (handoff_status, next_attempt_at);
    create index if not exists supplier_order_ref on supplier_order (supplier_id, supplier_ref);
    create index if not exists supplier_order_method on supplier_order (shipping_method_id);

    create table if not exists supplier_order_line (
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
    create index if not exists supplier_order_line_line on supplier_order_line (order_line_id);
    create index if not exists supplier_order_line_product
      on supplier_order_line (supplier_product_id);

    create table if not exists shipment (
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

    create table if not exists return (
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
    create index if not exists return_order on return (order_id);
    create index if not exists return_change on return (order_change_id);
    create index if not exists return_statement on return (withdrawal_statement_id);

    create table if not exists return_line (
      return_id text not null references return on delete cascade,
      order_line_id text not null references order_line on delete cascade,
      quantity integer not null check (quantity > 0),
      received_quantity integer not null default 0 check (received_quantity >= 0),
      primary key (return_id, order_line_id)
    );
    create index if not exists return_line_line on return_line (order_line_id);
  `);
});
