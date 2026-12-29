import { type Db } from "../platform/database.js";

/**
 * Do something once for a message, however many times it is received.
 *
 * @param db The transaction that does it: both are kept, or neither.
 * @param source Who sends the message.
 * @param id Its id, for them.
 * @returns Whether it is the first time.
 */
export async function isFirstTime(db: Db, source: string, id: string): Promise<boolean> {
  // A second call at the same instant waits here for the end of the first one.
  const { numInsertedOrUpdatedRows } = await db
    .insertInto("inbound_webhook")
    .values({ source, external_event_id: id, processed_at: new Date() })
    .onConflict((conflict) => conflict.doNothing())
    .executeTakeFirst();
  return numInsertedOrUpdatedRows === 1n;
}
