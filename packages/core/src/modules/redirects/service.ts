import type { Context, InferTypeOf } from "@medusajs/framework/types";
import {
  generateEntityId,
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
} from "@medusajs/framework/utils";
import { lockKey, sql } from "../../lib/sql";
import { PathRecord } from "./models";

export type PathKind = InferTypeOf<typeof PathRecord>["kind"];

/** The address of a record now. */
interface CurrentPath {
  entityId: string;
  /** Empty when the address is the same in every language. */
  locale?: string;
  path: string;
}

/** An address that leads to another one. */
export interface Redirect {
  kind: PathKind;
  entity_id: string;
  locale: string;
  from: string;
  to: string;
}

/** Remembers the addresses of products, categories and pages, so that the old ones still lead there. */
export default class RedirectsModuleService extends MedusaService({ PathRecord }) {
  /**
   * Record where things are now. What had another address keeps it as an old one. An old address
   * that something else takes stops being one. Two of them never have the same address.
   *
   * @param kind What they are.
   * @param paths Their addresses.
   * @param sharedContext Medusa's transaction context.
   */
  @InjectTransactionManager()
  async record(
    kind: PathKind,
    paths: readonly CurrentPath[],
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    if (paths.length === 0) return;
    // One at a time, or two changes of the same addresses could wait for each other.
    await lockKey(sharedContext, `paths:${kind}`);
    const rows = JSON.stringify(
      paths.map(({ entityId, locale = "", path }) => ({
        id: generateEntityId(undefined, "path"),
        entity_id: entityId,
        locale,
        path,
      })),
    );
    const given =
      "jsonb_to_recordset(?::jsonb) as given(id text, entity_id text, locale text, path text)";
    await sql(
      sharedContext,
      `update path_record known set is_current = false, updated_at = now()
       from ${given}
       where known.kind = ? and known.entity_id = given.entity_id and known.locale = given.locale
         and known.path <> given.path and known.is_current`,
      [rows, kind],
    );
    await sql(
      sharedContext,
      `insert into path_record (id, kind, entity_id, locale, path, is_current)
       select distinct on (locale, path) id, ?, entity_id, locale, path, true from ${given}
       on conflict (kind, locale, path) where deleted_at is null
       do update set entity_id = excluded.entity_id, is_current = true, updated_at = now()
       where path_record.entity_id <> excluded.entity_id or not path_record.is_current`,
      [kind, rows],
    );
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

  /**
   * List the old addresses, each with the current one of the same record.
   *
   * @param sharedContext Medusa's transaction context.
   * @returns The redirects.
   */
  @InjectTransactionManager()
  async listRedirects(@MedusaContext() sharedContext: Context = {}): Promise<Redirect[]> {
    return sql<Redirect[]>(
      sharedContext,
      `select old.kind, old.entity_id, old.locale, old.path as "from", current.path as "to"
       from path_record old
       join path_record current on current.kind = old.kind and current.entity_id = old.entity_id
         and current.locale = old.locale and current.is_current and current.deleted_at is null
       where not old.is_current and old.deleted_at is null
       order by old.kind, old.locale, old.path`,
    );
  }
}
