/** Suppliers, what they sell and how they ship. */
export const supply = `
create table supplier (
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
create unique index on supplier (is_active) where is_active and deleted_at is null;
alter table stock_location add foreign key (supplier_id) references supplier;
create unique index on stock_location (supplier_id);

create table supplier_product (
  id text primary key,
  supplier_id text not null references supplier on delete cascade,
  variant_id text not null references variant on delete cascade,
  supplier_sku text not null,
  unit_cost numeric(14, 3) not null check (unit_cost >= 0),
  currency_code text not null,
  synced_at timestamptz,
  unique (supplier_id, variant_id)
);
create index on supplier_product (variant_id);
create index on supplier_product (supplier_id, supplier_sku);

create table shipping_method (
  id text primary key,
  supplier_id text not null references supplier on delete cascade,
  code text not null,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (supplier_id, code)
);

create table shipping_rate (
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
create index on shipping_rate (country_code, currency_code);
`;
