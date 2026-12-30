import { defineShop } from "@moduler/sdk/storefront";
import { SHOP } from "../i18n/index.ts";

export default defineShop({
  texts: SHOP,
  routes: {
    "GET /welcome/:handle": {},
    "POST /attribution": {},
    "POST /sign-in": { isForm: true },
    "POST /sign-in/confirm": { isSignIn: true },
    "GET /me": { session: "own" },
    "POST /me/payout-method": { session: "own" },
  },
});
