import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261227120100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "supplier" add column if not exists "secrets" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "supplier" drop column if exists "secrets";`);
  }
}
