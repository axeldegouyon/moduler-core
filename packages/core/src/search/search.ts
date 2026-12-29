import { sql } from "kysely";
import { anywhere, type Db } from "../platform/database.js";
import type { SearchEntryTable } from "./tables.js";

/** How many of each kind are shown: whoever wants more opens the list. */
const EACH = 5;
const KINDS = ["ORDER", "CUSTOMER", "PRODUCT"] as const satisfies SearchEntryTable["kind"][];

/** Something that the search of the admin found. */
export interface SearchResult {
  kind: SearchEntryTable["kind"];
  id: string;
  label: string;
}

/**
 * Find orders, customers and products at once.
 *
 * @param db The database.
 * @param text What the operator types. Each word must be there.
 * @returns The last ones of each kind.
 */
export async function search(db: Db, text: string): Promise<SearchResult[]> {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (words.length === 0) return [];
  const matches = sql.join(
    words.map((word) => sql`entry.words like ${anywhere(word)}`),
    sql` and `,
  );
  const { rows } = await sql<SearchResult>`
    select kind.name as kind, found.id, found.label
    from unnest(${sql.val([...KINDS])}::text[]) with ordinality as kind (name, rank)
    cross join lateral (
      select entity_id as id, label, at from search_entry entry
      where entry.kind = kind.name and ${matches} order by at desc limit ${EACH}
    ) found order by kind.rank, found.at desc`.execute(db);
  return rows;
}
