import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261227120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "store_module" ("key" text not null, "is_active" boolean not null default false, "settings" jsonb not null default '{}', "secrets" text null, "updated_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "store_module_pkey" primary key ("key"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_store_module_deleted_at" ON "store_module" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "store_module" cascade;`);
  }
}
