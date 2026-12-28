import { defineTheme } from "@moduler/storefront/theme";
import content from "./content/index.js";
import * as parts from "./parts.js";

/** The smallest theme that passes. */
export default defineTheme({
  color: "#ffffff",
  content,
  Logo: parts.Logo,
  Layout: parts.Layout,
  Home: parts.Home,
  Articles: parts.Articles,
  Content: parts.Content,
  Landing: parts.Landing,
  AfterPurchase: parts.AfterPurchase,
  productLayout: () => parts.Product,
  categoryLayout: () => parts.Category,
});
