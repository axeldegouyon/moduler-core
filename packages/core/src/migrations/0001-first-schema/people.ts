/** Customers. */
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
`;
