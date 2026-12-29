import type { Default } from "../platform/database.js";

/** A picture of the library. */
export interface MediaFileTable {
  id: string;
  file_key: string | null;
  url: string;
  digest: string | null;
  name: string;
  width: number | null;
  height: number | null;
  size: number | null;
  uploaded_by: string | null;
  created_at: Default<Date>;
}

/** The description of a picture in a language. */
export interface MediaTextTable {
  media_id: string;
  locale: string;
  alt: string;
}
