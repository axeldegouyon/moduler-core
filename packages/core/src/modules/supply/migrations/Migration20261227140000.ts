import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Replaces the values that a column accepts. */
const accept = (table: string, column: string, values: string[]) => [
  `alter table if exists "${table}" drop constraint if exists "${table}_${column}_check";`,
  `alter table if exists "${table}" add constraint "${table}_${column}_check" check ("${column}" in (${values
    .map((value) => `'${value}'`)
    .join(", ")}));`,
];

/** Orders whose status an operator sets, and stores that ship their orders themselves. */
export class Migration20261227140000 extends Migration {
  override async up(): Promise<void> {
    const queries = [
      ...accept("supplier_order", "handoff_status", [
        "PENDING",
        "SUBMITTED",
        "IN_MANUAL_QUEUE",
        "BY_HAND",
        "CANCELLED",
      ]),
      `alter table if exists "supplier_order" add column if not exists "supplier_stage" text check ("supplier_stage" in ('RECEIVED', 'PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELLED')) null;`,
      ...accept("order_stage_event", "source", ["callback", "poll", "operator", "store"]),
      // An order can reach a stage again, once an operator moved it back.
      `drop index if exists "IDX_order_stage_event_supplier_order_id_stage_unique";`,
    ];
    for (const query of queries) this.addSql(query);
  }

  override async down(): Promise<void> {
    const queries = [
      `delete from "order_stage_event" one using "order_stage_event" later where one.supplier_order_id = later.supplier_order_id and one.stage = later.stage and (one.created_at, one.id) > (later.created_at, later.id);`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_order_stage_event_supplier_order_id_stage_unique" ON "order_stage_event" ("supplier_order_id", "stage") WHERE deleted_at IS NULL;`,
      `update "order_stage_event" set "source" = 'operator' where "source" = 'store';`,
      ...accept("order_stage_event", "source", ["callback", "poll", "operator"]),
      `alter table if exists "supplier_order" drop column if exists "supplier_stage";`,
      `update "supplier_order" set "handoff_status" = 'IN_MANUAL_QUEUE' where "handoff_status" = 'BY_HAND';`,
      ...accept("supplier_order", "handoff_status", [
        "PENDING",
        "SUBMITTED",
        "IN_MANUAL_QUEUE",
        "CANCELLED",
      ]),
    ];
    for (const query of queries) this.addSql(query);
  }
}
