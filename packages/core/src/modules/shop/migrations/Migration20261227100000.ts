import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261227100000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "shop_picture" ("id" text not null, "name" text not null, "media_id" text not null, "updated_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "shop_picture_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_shop_picture_deleted_at" ON "shop_picture" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_shop_picture_name_unique" ON "shop_picture" ("name") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_shop_picture_media_id" ON "shop_picture" ("media_id") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `create table if not exists "shop_text" ("id" text not null, "name" text not null, "locale" text not null, "text" text not null, "updated_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "shop_text_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_shop_text_deleted_at" ON "shop_text" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_shop_text_name_locale_unique" ON "shop_text" ("name", "locale") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "shop_picture" cascade;`);
    this.addSql(`drop table if exists "shop_text" cascade;`);
  }
}
