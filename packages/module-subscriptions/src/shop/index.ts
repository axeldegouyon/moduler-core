import { defineShop } from "@moduler/storefront/shop";
import { SHOP } from "../i18n/index.ts";

const customer = { session: "customer" } as const;

export default defineShop({
  texts: SHOP,
  routes: {
    "GET /": customer,
    "POST /link": {},
    "POST /agreement": customer,
    "POST /:id": customer,
    "POST /:id/:action": customer,
  },
});
