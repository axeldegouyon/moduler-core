import type { Default } from "../platform/database.js";

/** A text of the shop that an operator changed. */
export interface ShopTextTable {
  name: string;
  locale: string;
  text: string;
  updated_by: string;
  updated_at: Default<Date>;
}

/** A picture of the shop that an operator chose. */
export interface ShopPictureTable {
  name: string;
  media_id: string;
  updated_by: string;
  updated_at: Default<Date>;
}
