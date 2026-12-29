import type { Default } from "../platform/database.js";

/** What a customer thinks of a product. */
export interface ReviewTable {
  id: string;
  order_line_id: string | null;
  product_id: string;
  rating: number;
  title: string | null;
  body: string;
  display_name: string;
  locale: string;
  publish_consent: boolean;
  status: Default<"PENDING" | "PUBLISHED" | "REJECTED">;
  moderated_by: string | null;
  moderated_at: Date | null;
  created_at: Default<Date>;
}

/** A photo of a review. */
export interface ReviewPhotoTable {
  review_id: string;
  position: number;
  file_key: string;
  url: string;
}

/** The link that lets a customer write. */
export interface ReviewInviteTable {
  order_id: string;
  token_hash: string;
  expires_at: Date;
  used_at: Date | null;
  created_at: Default<Date>;
}
