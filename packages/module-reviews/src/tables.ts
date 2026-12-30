import type { Default } from "@moduler/sdk/feature";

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

/** The tables of the module. */
export interface ReviewTables {
  review: ReviewTable;
  review_photo: ReviewPhotoTable;
}
