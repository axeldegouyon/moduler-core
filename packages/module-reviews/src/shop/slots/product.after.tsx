import type { PageSlotProps } from "@moduler/storefront/shop";
import { readPublished } from "../published.ts";
import { Reviews } from "../reviews.tsx";

/** The reviews of the product. */
export default async function ProductReviews(props: PageSlotProps<"product.after">) {
  return <Reviews productId={props.productId} first={await readPublished(props)} />;
}
