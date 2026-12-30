import type { PageSlotProps } from "@moduler/storefront/shop";
import type { ReviewPage } from "../shown.ts";

/** @param props What a place on the page of a product gives. @returns The first reviews of it. */
export const readPublished = (props: PageSlotProps<"product.after">): Promise<ReviewPage> =>
  props.context.readModule(`reviews/products/${props.productId}`, {
    query: { limit: 10 },
    productIds: [props.productId],
  });
