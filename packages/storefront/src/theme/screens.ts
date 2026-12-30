import type { ComponentType, ReactNode } from "react";
import type { AccountPage } from "../account/account.js";
import type { SignInPage } from "../account/sign-in.js";
import type { Checkout, CheckoutReturn, OrderConfirmation } from "../checkout/checkout.js";
import type { CartDrawer, CartPage } from "../components/cart.js";
import type { PrivacyRequestPage } from "../components/forms.js";
import type { ConsentBanner } from "../consent/banner.js";
import type { OrderStatusPage } from "../orders/order-status.js";
import type { WithdrawalPage } from "../orders/withdrawal.js";
import type { SlotPart } from "../slots/slots.js";
import type { Theme } from "./contract.js";

/**
 * The screens that every store has. A theme replaces one with a file of the same name in its
 * folder `overrides/core/`, such as `overrides/core/cart.tsx`.
 */
export interface Screens {
  account: typeof AccountPage;
  cart: typeof CartPage;
  "cart-drawer": typeof CartDrawer;
  checkout: typeof Checkout;
  "checkout-return": typeof CheckoutReturn;
  consent: typeof ConsentBanner;
  "order-confirmed": typeof OrderConfirmation;
  "order-status": typeof OrderStatusPage;
  "privacy-request": typeof PrivacyRequestPage;
  "sign-in": typeof SignInPage;
  withdrawal: typeof WithdrawalPage;
}

/** A theme, with what the build chose for it: its own screens, and those of the modules. */
export interface BuiltTheme {
  theme: Theme<string>;
  screens: Screens;
  /** What the modules show in the places of the pages. */
  parts: readonly SlotPart[];
  /** Goes around every page: it gives to the screens what the modules show in them. */
  Slots: ComponentType<{ children: ReactNode }>;
}
