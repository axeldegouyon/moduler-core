import type { PageSlotProps } from "@moduler/storefront/shop";
import { RatingSummary } from "../reviews.tsx";

/** What customers think of the product, below its title. */
export default function Rating({ product }: PageSlotProps<"product.summary">) {
  return product.rating && <RatingSummary rating={product.rating} />;
}
