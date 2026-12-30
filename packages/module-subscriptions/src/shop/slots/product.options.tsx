import type { PageSlotProps } from "@moduler/storefront/shop";
import { SubscriptionOption } from "../option.tsx";

/** How often the product is delivered. */
export default function Option({ product }: PageSlotProps<"product.options">) {
  return <SubscriptionOption product={product} />;
}
