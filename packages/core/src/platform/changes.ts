import type { Kysely, Transaction } from "kysely";
import type { Tables } from "../tables.js";
import type { Cache } from "./cache.js";
import type { Db } from "./database.js";
import { defineJob, type Queue } from "./queue.js";

/** Forgets the answers and the pages that show what changed. */
export const expireTags = defineJob<{ tags: string[] }>("expire", { lane: "expire", tries: 30 });

/** What a transaction changed, until it ends. */
const changed = new WeakMap<object, Set<string>>();

/** Runs the changes of the store, each in one transaction. */
export class Changes {
  /** @param deps The database, the queue and the cache. */
  constructor(
    private readonly deps: {
      db: Kysely<Tables>;
      queue: Pick<Queue, "send">;
      cache: Pick<Cache, "expire">;
    },
  ) {}

  /**
   * Change the store: everything, or nothing.
   *
   * @param work What to write. It never calls another server: that would keep the rows locked, and
   *   a connection busy, for as long as this server takes to answer.
   * @param db A transaction that is already open, which the work then joins.
   * @returns What the work returns.
   */
  async run<T>(work: (db: Transaction<Tables>) => Promise<T>, db?: Db): Promise<T> {
    if (db?.isTransaction) return work(db as Transaction<Tables>);
    const { queue, cache } = this.deps;
    let tags: string[] = [];
    const result = await this.deps.db.transaction().execute(async (transaction) => {
      const own = new Set<string>();
      changed.set(transaction, own);
      const done = await work(transaction);
      tags = [...own];
      // In the transaction, so that a crash cannot leave an old price in the cache.
      if (tags.length > 0) await queue.send(transaction, expireTags, { tags });
      return done;
    });
    // At once too, so that whoever made the change sees it. The job repeats it if this fails.
    if (tags.length > 0) await cache.expire(tags).catch(() => undefined);
    return result;
  }
}

/**
 * Say what a transaction changes, so that nobody reads an old answer after it.
 *
 * @param db The transaction, opened by `Changes.run`.
 * @param tags What changes.
 */
export function touch(db: Db, ...tags: string[]): void {
  const own = changed.get(db);
  if (!own) throw new Error("Only a transaction of Changes.run can expire an answer");
  tags.forEach((tag) => own.add(tag));
}

/** @param own A transaction with other plugins. @param db The one that it was made from. */
export function adopt(own: Db, db: Db): void {
  const tags = changed.get(db);
  if (tags) changed.set(own, tags);
}
