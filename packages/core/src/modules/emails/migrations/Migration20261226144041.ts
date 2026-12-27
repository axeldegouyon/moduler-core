import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226144041 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "email_text" drop constraint if exists "email_text_template_locale_unique";`,
    );
    this.addSql(
      `create table if not exists "email_text" ("id" text not null, "template" text not null, "locale" text not null, "subject" text not null, "body" text not null, "action" text null, "updated_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "email_text_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_email_text_deleted_at" ON "email_text" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_text_template_locale_unique" ON "email_text" ("template", "locale") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "email_text" cascade;`);
  }
}
