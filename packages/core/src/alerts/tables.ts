import type { Default } from "../platform/database.js";

/** What the operators have to do, shown by the bell of the admin. */
export interface OperatorNoticeTable {
  id: string;
  key: string;
  title: string;
  description: string | null;
  created_at: Default<Date>;
}
