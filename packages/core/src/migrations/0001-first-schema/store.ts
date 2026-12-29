/** Settings, modules, operators, sign-ins and logs. */
export const store = `
create table store_setting (
  key text primary key,
  value jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table store_module (
  key text primary key,
  is_active boolean not null default false,
  settings jsonb not null default '{}',
  secrets text,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table operator (
  id text primary key,
  email text not null unique check (email = lower(email)),
  name text not null,
  email_verified boolean not null default false,
  image text,
  two_factor_enabled boolean not null default false,
  role text check (role in ('OWNER', 'MANAGER', 'SUPPORT')),
  phone text,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table operator_session (
  id text primary key,
  operator_id text not null references operator on delete cascade,
  token text not null unique,
  expires_at timestamptz not null,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on operator_session (operator_id);

create table operator_credential (
  id text primary key,
  operator_id text not null references operator on delete cascade,
  account_id text not null,
  provider_id text not null,
  password text,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on operator_credential (operator_id);

create table operator_two_factor (
  id text primary key,
  operator_id text not null references operator on delete cascade,
  secret text not null,
  backup_codes text not null,
  verified boolean not null default true,
  failed_verification_count integer not null default 0,
  locked_until timestamptz
);
create index on operator_two_factor (operator_id);
create index on operator_two_factor (secret);

create table operator_verification (
  id text primary key,
  identifier text not null,
  value text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on operator_verification (identifier);

create table operator_notice (
  id text primary key,
  key text not null unique,
  title text not null,
  description text,
  created_at timestamptz not null default now()
);
create index on operator_notice (created_at desc);

create table sign_in_throttle (
  key text primary key,
  failures integer not null,
  last_attempt_at timestamptz not null
);
create index on sign_in_throttle (last_attempt_at);

create function moduler_refuse_update() returns trigger language plpgsql as $$
begin
  raise exception 'Rows of % cannot be changed', tg_table_name;
end $$;

create table audit_log (
  id text primary key,
  actor_type text not null check (actor_type in ('user', 'system')),
  actor_id text,
  actor_email text,
  action text not null,
  resource_id text,
  changes jsonb not null,
  outcome text not null check (outcome in ('DONE', 'REFUSED', 'FAILED')),
  occurred_at timestamptz not null
);
create index on audit_log (occurred_at desc);
create trigger audit_log_append_only before update on audit_log
  for each row execute function moduler_refuse_update();

create table auth_log (
  id text primary key,
  actor_type text not null check (actor_type in ('user', 'customer', 'affiliate')),
  email text,
  method text not null check (method in
    ('PASSWORD', 'SECOND_FACTOR', 'EMAIL_LINK', 'PASSWORD_RESET', 'PASSWORD_CHANGE')),
  outcome text not null check (outcome in ('SUCCEEDED', 'FAILED', 'DELAYED')),
  ip_address text,
  device text,
  occurred_at timestamptz not null
);
create index on auth_log (occurred_at desc);
create trigger auth_log_append_only before update on auth_log
  for each row execute function moduler_refuse_update();
`;
