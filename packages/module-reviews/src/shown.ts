/** What the shop shows of the reviews. */
export interface Review {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  display_name: string;
  locale: string;
  created_at: string;
  photos: string[];
}

export interface ReviewPage {
  reviews: Review[];
  count: number;
  average: number | null;
}
