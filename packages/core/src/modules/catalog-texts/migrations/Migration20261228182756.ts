import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261228182756 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "product_text" drop constraint if exists "product_text_product_id_locale_unique";`,
    );
    this.addSql(
      `alter table if exists "product_text" drop constraint if exists "product_text_path_locale_unique";`,
    );
    this.addSql(
      `alter table if exists "category_text" drop constraint if exists "category_text_category_id_locale_unique";`,
    );
    this.addSql(
      `alter table if exists "category_text" drop constraint if exists "category_text_path_locale_unique";`,
    );
    this.addSql(
      `create table if not exists "category_text" ("id" text not null, "category_id" text not null, "locale" text not null, "path" text not null, "seo_title" text null, "seo_description" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "category_text_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_category_text_deleted_at" ON "category_text" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_category_text_path_locale_unique" ON "category_text" ("path", "locale") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_category_text_category_id_locale_unique" ON "category_text" ("category_id", "locale") WHERE deleted_at IS NULL;`,
    );

    this.addSql(
      `create table if not exists "product_text" ("id" text not null, "product_id" text not null, "locale" text not null, "path" text not null, "seo_title" text null, "seo_description" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "product_text_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_product_text_deleted_at" ON "product_text" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_product_text_path_locale_unique" ON "product_text" ("path", "locale") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_product_text_product_id_locale_unique" ON "product_text" ("product_id", "locale") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "category_text" cascade;`);

    this.addSql(`drop table if exists "product_text" cascade;`);
  }
}
