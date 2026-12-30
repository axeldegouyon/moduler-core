import { defineScript } from "@moduler/sdk";

/** Adds the settings of the module, turned off, and its tables. */
export default defineScript(async ({ data, query }) => {
  await data.add();
  await query(`
    create table if not exists subscription_offer (
      product_id text primary key references product on delete cascade,
      -- The days between two deliveries that the product offers, the shortest first.
      intervals integer[] not null check (cardinality(intervals) > 0)
    );

    create table if not exists subscription (
      id text primary key,
      customer_id text not null references customer,
      variant_id text not null references variant,
      shipping_method_id text,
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
    create index if not exists subscription_customer on subscription (customer_id);
    create index if not exists subscription_variant on subscription (variant_id);
    create index if not exists subscription_address on subscription (shipping_address_id);
    create index if not exists subscription_next on subscription (next_renewal_on)
      where status = 'ACTIVE';

    create table if not exists subscription_renewal (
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
    create index if not exists subscription_renewal_cart on subscription_renewal (cart_id);
    create index if not exists subscription_renewal_next on subscription_renewal (next_attempt_at)
      where status = 'PENDING';
  `);
});
