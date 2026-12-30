import type { PageSlotProps } from "@moduler/sdk/storefront";
import { SubscriptionOption } from "../option.tsx";

/** How often the product is delivered. */
export default function Option({ product }: PageSlotProps<"product.options">) {
  return <SubscriptionOption product={product} />;
}
