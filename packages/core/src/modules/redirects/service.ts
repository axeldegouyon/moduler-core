import type { Context, InferTypeOf } from "@medusajs/framework/types";
import {
  generateEntityId,
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
} from "@medusajs/framework/utils";
import { sql } from "../../lib/sql";
import { PathRecord } from "./models";

export type PathKind = InferTypeOf<typeof PathRecord>["kind"];

/** A path in a language. */
export interface LocalPath {
  locale: string;
  path: string;
}

/** Remembers the old addresses of products, categories and pages, so that they still lead there. */
export default class RedirectsModuleService extends MedusaService({ PathRecord }) {
  /**
   * Remember addresses that a record leaves. One that something else had before is now its own.
   *
   * @param kind What the record is.
   * @param entityId The record.
   * @param paths Its former paths.
   * @param sharedContext Medusa's transaction context.
   */
  @InjectTransactionManager()
  async remember(
    kind: PathKind,
    entityId: string,
    paths: readonly LocalPath[],
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    if (paths.length === 0) return;
    const rows = paths.map(({ locale, path }) => ({
      id: generateEntityId(undefined, "path"),
      locale,
      path,
    }));
    await sql(
      sharedContext,
      `insert into path_record (id, kind, entity_id, locale, path)
       select id, ?, ?, locale, path
       from jsonb_to_recordset(?::jsonb) as given(id text, locale text, path text)
       on conflict (kind, path, locale) where deleted_at is null
       do update set entity_id = excluded.entity_id, updated_at = now()`,
      [kind, entityId, JSON.stringify(rows)],
    );
  }

  /**
   * Find what had a path.
   *
   * @param kind What it is.
   * @param path The path.
   * @returns The records, with the language in which it was theirs.
   */
  async find(kind: PathKind, path: string): Promise<{ id: string; locale: string }[]> {
    const rows = await this.listPathRecords({ kind, path }, { select: ["entity_id", "locale"] });
    return rows.map(({ entity_id, locale }) => ({ id: entity_id, locale }));
  }

  /**
   * Forget the addresses of what no longer exists.
   *
   * @param kind What it was.
   * @param entityIds The records.
   */
  async forget(kind: PathKind, entityIds: string[]): Promise<void> {
    if (entityIds.length > 0) await this.deletePathRecords({ kind, entity_id: entityIds });
  }
}
