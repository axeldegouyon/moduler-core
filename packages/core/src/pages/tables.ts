import type { Default } from "../platform/database.js";

/** A page, a legal text or an article. */
export interface PageTable {
  id: string;
  type: "PAGE" | "LEGAL" | "ARTICLE";
  status: Default<"DRAFT" | "PUBLISHED">;
  role: string | null;
  tags: Default<string[]>;
  hero_media_id: string | null;
  published_at: Date | null;
  created_by: string;
  updated_by: string;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** A page in a language. */
export interface PageTextTable {
  page_id: string;
  locale: string;
  path: string;
  title: string;
  description: string;
  content: string;
  seo_title: string | null;
  seo_description: string | null;
  version: Default<number>;
  written_at: Date;
}

/** A picture that a page shows. */
export interface PageMediaTable {
  page_id: string;
  media_id: string;
}
