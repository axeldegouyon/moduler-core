import { defineScript } from "@moduler/sdk";

/** Adds the settings of the module, turned off, and its tables. */
export default defineScript(async ({ data, query }) => {
  await data.add();
  await query(`
    create table if not exists affiliate (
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

    create table if not exists affiliate_code (
      code text primary key check (code = upper(code)),
      affiliate_id text not null references affiliate on delete cascade,
      created_at timestamptz not null default now()
    );
    create index if not exists affiliate_code_affiliate on affiliate_code (affiliate_id);

    create table if not exists affiliate_payout (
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
    create index if not exists affiliate_payout_affiliate
      on affiliate_payout (affiliate_id, created_at desc);
    create index if not exists affiliate_payout_ref on affiliate_payout (provider_ref)
      where provider_ref is not null;
    create index if not exists affiliate_payout_open on affiliate_payout (status)
      where status in ('PENDING', 'APPROVED', 'SENT');

    create table if not exists commission_entry (
      id text primary key,
      -- Not a reference: the accounts of an affiliate outlive an order that is deleted.
      order_id text not null,
      affiliate_id text not null references affiliate,
      -- Whether a code or a link brought the order.
      source text not null check (source in ('CODE', 'LINK')),
      -- The refund or the dispute that takes it back.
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
    create index if not exists commission_entry_affiliate
      on commission_entry (affiliate_id, created_at desc);
    create index if not exists commission_entry_payout on commission_entry (payout_id);
    create index if not exists commission_entry_due on commission_entry (approve_after)
      where status = 'PENDING' and not is_held;
  `);
});
