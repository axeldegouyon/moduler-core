/** Pictures, products, categories, prices and stock. */
export const catalog = `
create table media_file (
  id text primary key,
  file_key text,
  url text not null,
  digest text unique,
  name text not null,
  width integer,
  height integer,
  size integer,
  uploaded_by text,
  created_at timestamptz not null default now()
);
create unique index on media_file (url);
create index on media_file (created_at desc);

create table media_text (
  media_id text not null references media_file on delete cascade,
  locale text not null,
  alt text not null,
  primary key (media_id, locale)
);

create table product (
  id text primary key,
  handle text not null,
  status text not null default 'DRAFT' check (status in ('DRAFT', 'PUBLISHED')),
  vat_class text not null default 'NORMAL' check (vat_class in ('NORMAL', 'REDUCED', 'ZERO')),
  subscription_intervals integer[] not null default '{}',
  sold_recently integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index on product (handle) where deleted_at is null;
create index on product (created_at desc, id) where status = 'PUBLISHED' and deleted_at is null;
create index on product (sold_recently desc, id) where status = 'PUBLISHED' and deleted_at is null;

create table product_text (
  product_id text not null references product on delete cascade,
  locale text not null,
  title text,
  subtitle text,
  description text,
  attributes jsonb not null default '{}',
  path text not null,
  seo_title text,
  seo_description text,
  primary key (product_id, locale),
  unique (locale, path)
);

create table product_media (
  product_id text not null references product on delete cascade,
  position integer not null,
  media_id text not null references media_file,
  primary key (product_id, position)
);
create index on product_media (media_id);

create table product_option (
  id text primary key,
  product_id text not null references product on delete cascade,
  position integer not null,
  title text not null,
  translations jsonb not null default '{}',
  unique (product_id, title)
);

create table product_option_value (
  id text primary key,
  option_id text not null references product_option on delete cascade,
  position integer not null,
  value text not null,
  translations jsonb not null default '{}',
  unique (option_id, value)
);

create table variant (
  id text primary key,
  product_id text not null references product on delete cascade,
  position integer not null default 0,
  sku text,
  title text not null,
  translations jsonb not null default '{}',
  weight_g integer check (weight_g > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index on variant (sku) where deleted_at is null;
create index on variant (product_id, position);

create table variant_option_value (
  variant_id text not null references variant on delete cascade,
  option_id text not null references product_option on delete cascade,
  value_id text not null references product_option_value on delete cascade,
  primary key (variant_id, option_id)
);
create index on variant_option_value (value_id);
create index on variant_option_value (option_id);

create table variant_component (
  variant_id text not null references variant on delete cascade,
  component_id text not null references variant,
  quantity integer not null check (quantity > 0),
  primary key (variant_id, component_id),
  check (variant_id <> component_id)
);
create index on variant_component (component_id);

create table category (
  id text primary key,
  handle text not null,
  parent_id text references category,
  position integer not null default 0,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (id <> parent_id)
);
create unique index on category (handle) where deleted_at is null;
create index on category (parent_id);

create table category_text (
  category_id text not null references category on delete cascade,
  locale text not null,
  name text,
  description text,
  path text not null,
  seo_title text,
  seo_description text,
  primary key (category_id, locale),
  unique (locale, path)
);

create table product_category (
  category_id text not null references category on delete cascade,
  product_id text not null references product on delete cascade,
  primary key (category_id, product_id)
);
create index on product_category (product_id);

create table path_record (
  kind text not null check (kind in ('PRODUCT', 'CATEGORY', 'PAGE')),
  locale text not null,
  path text not null,
  entity_id text not null,
  created_at timestamptz not null default now(),
  primary key (kind, locale, path)
);
create index on path_record (kind, entity_id);

create table manufacturer (
  id text primary key,
  name text not null,
  address text not null,
  country_code text not null,
  responsible_person_name text,
  responsible_person_address text,
  unique nulls not distinct
    (name, address, country_code, responsible_person_name, responsible_person_address)
);

create table product_safety (
  product_id text primary key references product on delete cascade,
  manufacturer_id text not null references manufacturer,
  identifier text not null,
  warnings jsonb not null,
  verified_by text not null,
  verified_at timestamptz not null
);
create index on product_safety (manufacturer_id);

create table approved_claim (
  id text primary key,
  product_id text not null references product on delete cascade,
  locale text not null,
  claim_text text not null,
  evidence_ref text,
  approved_by text,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);
create index on approved_claim (product_id);

create table variant_price (
  variant_id text not null references variant on delete cascade,
  currency_code text not null,
  min_quantity integer not null default 1 check (min_quantity > 0),
  amount numeric(14, 3) not null check (amount >= 0),
  primary key (variant_id, currency_code, min_quantity)
);

create table price_list (
  id text primary key,
  name text not null,
  is_active boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table price_list_price (
  price_list_id text not null references price_list on delete cascade,
  variant_id text not null references variant on delete cascade,
  currency_code text not null,
  amount numeric(14, 3) not null check (amount >= 0),
  primary key (price_list_id, variant_id, currency_code)
);
create index on price_list_price (variant_id, currency_code);

create table price_change (
  variant_id text not null references variant on delete cascade,
  currency_code text not null,
  changed_at timestamptz not null,
  amount numeric(14, 3) not null,
  on_sale boolean not null,
  primary key (variant_id, currency_code, changed_at)
);

create table stock_location (
  id text primary key,
  name text not null,
  supplier_id text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table stock_level (
  variant_id text not null references variant on delete cascade,
  location_id text not null references stock_location on delete cascade,
  on_hand integer check (on_hand >= 0),
  reserved integer not null default 0 check (reserved >= 0),
  updated_at timestamptz not null default now(),
  primary key (variant_id, location_id)
) with (fillfactor = 70);
create index on stock_level (location_id);
comment on column stock_level.on_hand is 'Null when it is never out of stock';
`;
