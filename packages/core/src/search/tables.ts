/** What the search of the admin reads. The database fills it. */
export interface SearchEntryTable {
  kind: "ORDER" | "CUSTOMER" | "PRODUCT";
  entity_id: string;
  label: string;
  words: string;
  at: Date;
}
