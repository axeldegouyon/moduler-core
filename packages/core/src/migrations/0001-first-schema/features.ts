/** Affiliates, subscriptions, reviews, pages, emails, events, privacy and reports. */
export const features = `
create table affiliate_payout (
  id text primary key,
  affiliate_id text not null references affiliate,
  provider text not null,
  amount numeric(14, 3) not null check (amount > 0),
  currency_code text not null,
  status text not null default 'PENDING'
    check (status in ('PENDING', 'APPROVED', 'SENT', 'PAID', 'FAILED')),
  idempotency_key text not null unique,
  provider_ref text,
  failure_reason text,
  approved_by text,
  approved_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on affiliate_payout (affiliate_id, created_at desc);
create index on affiliate_payout (provider_ref) where provider_ref is not null;
create index on affiliate_payout (status) where status in ('PENDING', 'APPROVED', 'SENT');

create table commission_entry (
  id text primary key,
  order_id text not null,
  affiliate_id text not null references affiliate,
  cause text,
  payout_id text references affiliate_payout on delete set null,
  base_amount numeric(14, 3) not null,
  rate double precision not null,
  amount numeric(14, 3) not null,
  currency_code text not null,
  status text not null default 'PENDING'
    check (status in ('PENDING', 'APPROVED', 'VOIDED', 'PAID')),
  approve_after timestamptz,
  is_held boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (order_id, cause)
);
create index on commission_entry (affiliate_id, created_at desc);
create index on commission_entry (payout_id);
create index on commission_entry (approve_after) where status = 'PENDING' and not is_held;
comment on column commission_entry.order_id is
  'Not a reference: the accounts of an affiliate outlive an order that is deleted after its years';
comment on column commission_entry.cause is 'The refund or the dispute that takes it back';

create table subscription (
  id text primary key,
  customer_id text not null references customer,
  variant_id text not null references variant,
  shipping_method_id text references shipping_method,
  shipping_address_id text not null references customer_address,
  payment_provider text not null,
  payment_method_ref text not null,
  quantity integer not null check (quantity > 0),
  interval_days integer not null check (interval_days > 0),
  next_renewal_on date not null,
  amount numeric(14, 3) not null,
  currency_code text not null,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'PAUSED', 'CANCELLED')),
  is_ending boolean not null default false,
  mandate_text text not null,
  mandate_version text not null,
  mandate_at timestamptz not null,
  first_line_id text unique references order_line on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz
);
create index on subscription (customer_id);
create index on subscription (variant_id);
create index on subscription (shipping_address_id);
create index on subscription (shipping_method_id);
create index on subscription (next_renewal_on) where status = 'ACTIVE';

create table subscription_renewal (
  id text primary key,
  subscription_id text not null references subscription on delete cascade,
  renewal_on date not null,
  order_id text unique references "order" on delete set null,
  cart_id text references cart on delete set null,
  status text not null default 'PENDING'
    check (status in ('PENDING', 'PAID', 'SKIPPED', 'POSTPONED', 'FAILED')),
  amount numeric(14, 3) not null,
  currency_code text not null,
  notified_at timestamptz,
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (subscription_id, renewal_on)
);
create index on subscription_renewal (cart_id);
create index on subscription_renewal (next_attempt_at) where status = 'PENDING';

create table review (
  id text primary key,
  order_line_id text unique references order_line on delete cascade,
  product_id text not null references product on delete cascade,
  rating integer not null check (rating between 1 and 5),
  title text,
  body text not null,
  display_name text not null,
  locale text not null,
  publish_consent boolean not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'PUBLISHED', 'REJECTED')),
  moderated_by text,
  moderated_at timestamptz,
  created_at timestamptz not null default now()
);
create index on review (product_id, created_at desc) where status = 'PUBLISHED';
create index on review (status, created_at desc);

create table review_photo (
  review_id text not null references review on delete cascade,
  position integer not null,
  file_key text not null,
  url text not null,
  primary key (review_id, position)
);

create table review_invite (
  order_id text primary key references "order" on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index on review_invite (expires_at);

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

create table ad_spend_day (
  day date not null,
  channel text not null,
  amount numeric(14, 3) not null check (amount >= 0),
  currency_code text not null,
  source text not null check (source in ('manual', 'csv', 'api')),
  updated_at timestamptz not null default now(),
  primary key (day, channel)
);

create table pnl_day_note (
  day date primary key,
  cause text not null,
  updated_by text not null,
  updated_at timestamptz not null default now()
);
`;
