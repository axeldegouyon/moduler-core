import { defineScript } from "@moduler/sdk";

/** Adds the settings of the module, turned off, and its tables. */
export default defineScript(async ({ data, query }) => {
  await data.add();
  await query(`
    create table if not exists review (
      id text primary key,
      -- A review goes with its order: without it, nobody could find it to erase its author.
      order_line_id text unique references order_line on delete cascade,
      product_id text not null references product on delete cascade,
      rating integer not null check (rating between 1 and 5),
      title text,
      body text not null,
      display_name text not null,
      locale text not null,
      publish_consent boolean not null,
      status text not null default 'PENDING'
        check (status in ('PENDING', 'PUBLISHED', 'REJECTED')),
      moderated_by text,
      moderated_at timestamptz,
      created_at timestamptz not null default now()
    );
    create index if not exists review_product on review (product_id, created_at desc)
      where status = 'PUBLISHED';
    create index if not exists review_status on review (status, created_at desc);

    create table if not exists review_photo (
      review_id text not null references review on delete cascade,
      position integer not null,
      file_key text not null,
      url text not null,
      primary key (review_id, position)
    );
  `);
});
