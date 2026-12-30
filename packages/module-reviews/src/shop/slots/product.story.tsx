import type { PageSlotProps } from "@moduler/sdk/storefront";
import { readPublished } from "../published.ts";
import { PhotoStrip } from "../reviews.tsx";

/** The photos of the customers. */
export default async function Photos(props: PageSlotProps<"product.story">) {
  return <PhotoStrip reviews={(await readPublished(props)).reviews} />;
}
