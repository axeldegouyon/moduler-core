import { defineTheme } from "@modulerjs/storefront/theme";
import content from "./content/index.js";
import * as parts from "./parts.js";

/** The smallest theme that passes. */
export default defineTheme({
  color: "#ffffff",
  content,
  Logo: parts.Logo,
  Layout: parts.Layout,
  Home: parts.Home,
  Blog: parts.Blog,
  Content: parts.Content,
  Landing: parts.Landing,
  AfterPurchase: parts.AfterPurchase,
  productLayout: () => parts.Product,
  categoryLayout: () => parts.Category,
});
