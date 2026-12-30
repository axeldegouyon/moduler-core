/** Pages, emails, events and privacy. */
export const features = `
create table page (
  id text primary key,
  type text not null check (type in ('PAGE', 'LEGAL', 'ARTICLE')),
  status text not null default 'DRAFT' check (status in ('DRAFT', 'PUBLISHED')),
  role text unique,
  tags text[] not null default '{}',
  hero_media_id text references media_file,
  published_at timestamptz,
  created_by text not null,
  updated_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on page (hero_media_id);

create table page_text (
  page_id text not null references page on delete cascade,
  locale text not null,
  path text not null,
  title text not null,
  description text not null,
  content text not null,
  seo_title text,
  seo_description text,
  version integer not null default 1,
  written_at timestamptz not null,
  primary key (page_id, locale),
  unique (locale, path)
);

create table page_media (
  page_id text not null references page on delete cascade,
  media_id text not null references media_file,
  primary key (page_id, media_id)
);
create index on page_media (media_id);

create table shop_text (
  name text not null,
  locale text not null,
  text text not null,
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (name, locale)
);

create table shop_picture (
  name text primary key,
  media_id text not null references media_file,
  updated_by text not null,
  updated_at timestamptz not null default now()
);
create index on shop_picture (media_id);

create table email_text (
  template text not null,
  locale text not null,
  subject text not null,
  body text not null,
  action text,
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (template, locale)
);

create table email_log (
  id text primary key,
  idempotency_key text not null unique,
  template text not null,
  recipient text not null check (recipient = lower(recipient)),
  locale text not null,
  data jsonb not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'SENT', 'FAILED')),
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index on email_log (recipient);
create index on email_log (created_at);

create table webhook_endpoint (
  id text primary key,
  url text not null,
  event_types text[] not null,
  purpose text not null check (purpose in ('OPERATIONS', 'MARKETING')),
  secret_encrypted text not null,
  is_active boolean not null default true,
  consecutive_failures integer not null default 0,
  updated_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table event_outbox (
  id text primary key,
  name text not null,
  schema_version integer not null,
  subject_id text not null,
  customer_id text references customer on delete cascade,
  properties jsonb not null,
  user_agent text,
  occurred_at timestamptz not null
);
create index on event_outbox (subject_id, name, occurred_at desc);
create index on event_outbox (customer_id, name, occurred_at desc) where customer_id is not null;
create index on event_outbox (name, occurred_at desc);
create index on event_outbox (occurred_at);

create table event_delivery (
  id text primary key,
  event_id text not null references event_outbox on delete cascade,
  sink text not null,
  endpoint_id text references webhook_endpoint on delete cascade,
  module_key text references store_module on delete cascade,
  status text not null default 'PENDING'
    check (status in ('PENDING', 'SENT', 'SKIPPED_NO_CONSENT', 'SKIPPED_NO_EMAIL', 'FAILED')),
  attempts integer not null default 0,
  response_code integer,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique nulls not distinct (event_id, sink, endpoint_id)
);
create index on event_delivery (endpoint_id, created_at desc) where endpoint_id is not null;
create index on event_delivery (module_key) where module_key is not null;
create index on event_delivery (status) where status = 'PENDING';

create table browsing_event (
  id text not null,
  name text not null,
  subject_id text not null,
  product_id text,
  properties jsonb not null,
  occurred_at timestamptz not null,
  primary key (id, occurred_at)
) partition by range (occurred_at);
create index on browsing_event (subject_id, occurred_at desc);
create index on browsing_event using brin (occurred_at);

create table inbound_webhook (
  source text not null,
  external_event_id text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  primary key (source, external_event_id)
);
create index on inbound_webhook (received_at);

create table consent_record (
  id text primary key,
  subject_id text not null,
  customer_id text references customer on delete set null,
  purpose text not null check (purpose in ('ANALYTICS', 'MARKETING')),
  granted boolean not null,
  policy_version text not null,
  recorded_at timestamptz not null
);
create index on consent_record (subject_id, purpose, recorded_at desc);
create index on consent_record (customer_id, purpose, recorded_at desc)
  where customer_id is not null;
create index on consent_record (recorded_at);

create table privacy_request (
  id text primary key,
  email_hash text not null,
  kind text not null check (kind in ('EXPORT', 'ERASE')),
  requested_at timestamptz not null,
  verified_at timestamptz,
  completed_at timestamptz
);
create index on privacy_request (email_hash);
create index on privacy_request (requested_at);
`;
