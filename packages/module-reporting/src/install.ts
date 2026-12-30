import { defineScript } from "@moduler/sdk";

/** Adds the settings of the module, turned off, and its tables. */
export default defineScript(async ({ data, query }) => {
  await data.add();
  await query(`
    create table if not exists ad_spend_day (
      day date not null,
      channel text not null,
      amount numeric(14, 3) not null check (amount >= 0),
      currency_code text not null,
      source text not null check (source in ('manual', 'csv', 'api')),
      updated_at timestamptz not null default now(),
      primary key (day, channel)
    );

    create table if not exists day_note (
      day date primary key,
      cause text not null,
      updated_by text not null,
      updated_at timestamptz not null default now()
    );
  `);
});
