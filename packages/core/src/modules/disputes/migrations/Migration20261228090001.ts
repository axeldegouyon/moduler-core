import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Any payment module can report disputes: the provider is the name of a module. */
export class Migration20261228090001 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "payment_dispute" drop constraint if exists "payment_dispute_provider_check";`,
    );
    this.addSql(`update "payment_dispute" set "provider" = lower("provider");`);
  }

  override async down(): Promise<void> {
    this.addSql(`update "payment_dispute" set "provider" = upper("provider");`);
    this.addSql(
      `alter table if exists "payment_dispute" add constraint "payment_dispute_provider_check" check ("provider" in ('STRIPE', 'PAYPAL'));`,
    );
  }
}
