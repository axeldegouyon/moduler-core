import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Any payment module can pay affiliates: the provider is the name of a module. */
export class Migration20261228090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "affiliate" drop constraint if exists "affiliate_payout_provider_check";`,
    );
    // PostgreSQL gave the second one a number: "affiliate" has a column "payout_provider".
    for (const name of ["affiliate_payout_provider_check", "affiliate_payout_provider_check1"]) {
      this.addSql(`alter table if exists "affiliate_payout" drop constraint if exists "${name}";`);
    }
    this.addSql(`update "affiliate" set "payout_provider" = lower("payout_provider");`);
    this.addSql(
      `update "affiliate_payout" set "provider" = lower("provider") where "provider" <> 'MANUAL';`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`update "affiliate" set "payout_provider" = upper("payout_provider");`);
    this.addSql(`update "affiliate_payout" set "provider" = upper("provider");`);
    this.addSql(
      `alter table if exists "affiliate" add constraint "affiliate_payout_provider_check" check ("payout_provider" in ('PAYPAL', 'STRIPE'));`,
    );
    this.addSql(
      `alter table if exists "affiliate_payout" add constraint "affiliate_payout_provider_check1" check ("provider" in ('MANUAL', 'PAYPAL', 'STRIPE'));`,
    );
  }
}
