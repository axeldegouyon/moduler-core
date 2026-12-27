import { defineRouteConfig } from "@medusajs/admin-sdk";
import { ShopEditor, type ShopForm } from "../../../lib/editor/shop-editor";
import { useApi } from "../../../lib/ui/api";
import { Ready } from "../../../lib/ui/components";

/** The texts and the pictures of the shop, apart from its pages. */
export default function ShopPage() {
  const loaded = useApi<{ shop: ShopForm }>("shop");
  return <Ready of={loaded}>{({ shop }) => <ShopEditor form={shop} />}</Ready>;
}

export const config = defineRouteConfig({
  label: "menu.shop",
  translationNs: "moduler",
  rank: 2,
});
