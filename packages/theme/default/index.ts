import { defineTheme } from "@modulerjs/storefront-kit/theme";
import { StandardCategory } from "./category/standard.js";
import { Logo } from "./layout/logo.js";
import { StandardLayout } from "./layout/standard.js";
import { AfterPurchase } from "./pages/after-purchase.js";
import { Blog } from "./pages/blog.js";
import { Content } from "./pages/content.js";
import { Home } from "./pages/home.js";
import { Landing } from "./pages/landing.js";
import { StandardProduct } from "./product/standard.js";
import type { DefaultThemeText } from "./texts.js";

export type { DefaultThemeText } from "./texts.js";

/**
 * A plain and light design, the starting point of the others. The home page shows
 * `/images/hero.webp`, a file of the store.
 *
 * Each file of `category/`, `layout/`, `pages/` and `product/` is one design, and this list says
 * which one is used. The emails are apart, in `email/`, because the backend sends them.
 */
export default defineTheme<DefaultThemeText>({
  color: "#ffffff",
  Logo,
  Layout: StandardLayout,
  Home,
  Blog,
  Content,
  Landing,
  AfterPurchase,
  // One design is enough here. A theme that has several chooses one from what it receives.
  productLayout: () => StandardProduct,
  categoryLayout: () => StandardCategory,
});
