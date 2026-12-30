import { defineShop } from "@moduler/storefront/shop";
import { SHOP } from "../i18n/index.ts";

/** The photos of an order's reviews, encoded as text. */
const PHOTOS_BODY = 60_000_000;

export default defineShop({
  texts: SHOP,
  routes: {
    "GET /products/:id": {},
    "POST /lookup": {},
    "POST /": { maxBody: PHOTOS_BODY },
  },
});
