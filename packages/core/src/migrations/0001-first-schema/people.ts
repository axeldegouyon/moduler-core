/** Customers, affiliates and promotions. */
export const people = `
create table customer (
  id text primary key,
  email text not null check (email = lower(email)),
  first_name text,
  last_name text,
  phone text,
  locale text,
  has_account boolean not null default false,
  subject_id text,
  marketing_opt_in boolean,
  marketing_opted_at timestamptz,
  marketing_policy_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index on customer (email) where deleted_at is null;
create index on customer (subject_id);
create index on customer (created_at desc);
create index on customer (id) where marketing_opt_in and deleted_at is null;

create table customer_address (
  id text primary key,
  customer_id text not null references customer on delete cascade,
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
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on customer_address (customer_id);
create unique index on customer_address (customer_id) where is_default and deleted_at is null;

create table affiliate (
  id text primary key,
  handle text not null unique,
  display_name text not null,
  contact_email text not null unique check (contact_email = lower(contact_email)),
  commission_rate double precision not null check (commission_rate between 0 and 1),
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'PAUSED', 'CLOSED')),
  payout_provider text,
  payout_account text,
  payout_ready_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table promotion (
  id text primary key,
  name text not null,
  status text not null default 'ACTIVE' check (status in ('DRAFT', 'ACTIVE')),
  kind text not null check (kind in ('PERCENT', 'FIXED')),
  value numeric(14, 3) not null check (value > 0),
  currency_code text,
  applies_to text not null default 'ITEMS' check (applies_to in ('ITEMS', 'SHIPPING')),
  is_automatic boolean not null default false,
  minimum_amount numeric(14, 3),
  minimum_currency text,
  starts_at timestamptz,
  ends_at timestamptz,
  usage_limit integer check (usage_limit > 0),
  used integer not null default 0 check (used >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'PERCENT' or value <= 100),
  check (kind <> 'FIXED' or currency_code is not null),
  check ((minimum_amount is null) = (minimum_currency is null)),
  check (ends_at > starts_at)
);
create index on promotion (id) where is_automatic and status = 'ACTIVE';

create table promotion_target (
  id text primary key,
  promotion_id text not null references promotion on delete cascade,
  product_id text references product on delete cascade,
  category_id text references category on delete cascade,
  check (num_nonnulls(product_id, category_id) = 1),
  unique nulls not distinct (promotion_id, product_id, category_id)
);
create index on promotion_target (product_id);
create index on promotion_target (category_id);

create table promotion_code (
  id text primary key,
  promotion_id text not null references promotion on delete cascade,
  code text not null unique check (code = upper(code)),
  affiliate_id text references affiliate on delete cascade,
  recipient_email text check (recipient_email = lower(recipient_email)),
  reason text,
  expires_at timestamptz,
  usage_limit integer check (usage_limit > 0),
  used integer not null default 0 check (used >= 0),
  created_at timestamptz not null default now()
);
create index on promotion_code (promotion_id);
create index on promotion_code (affiliate_id) where affiliate_id is not null;
create index on promotion_code (recipient_email) where recipient_email is not null;
create index on promotion_code (expires_at) where expires_at is not null;
`;
