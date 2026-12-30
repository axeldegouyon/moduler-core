import { defineScript } from "@moduler/sdk";

/** Adds the settings of the module, turned off, and its tables. */
export default defineScript(async ({ data, query }) => {
  await data.add();
  await query(`
    create table if not exists promotion (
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
    create index if not exists promotion_automatic on promotion (id)
      where is_automatic and status = 'ACTIVE';

    create table if not exists promotion_target (
      id text primary key,
      promotion_id text not null references promotion on delete cascade,
      product_id text references product on delete cascade,
      category_id text references category on delete cascade,
      check (num_nonnulls(product_id, category_id) = 1),
      unique nulls not distinct (promotion_id, product_id, category_id)
    );
    create index if not exists promotion_target_product on promotion_target (product_id);
    create index if not exists promotion_target_category on promotion_target (category_id);

    create table if not exists promotion_code (
      id text primary key,
      promotion_id text not null references promotion on delete cascade,
      code text not null unique check (code = upper(code)),
      recipient_email text check (recipient_email = lower(recipient_email)),
      reason text,
      expires_at timestamptz,
      usage_limit integer check (usage_limit > 0),
      used integer not null default 0 check (used >= 0),
      created_at timestamptz not null default now()
    );
    create index if not exists promotion_code_promotion on promotion_code (promotion_id);
    create index if not exists promotion_code_recipient on promotion_code (recipient_email)
      where recipient_email is not null;
    create index if not exists promotion_code_end on promotion_code (expires_at)
      where expires_at is not null;
  `);
});
