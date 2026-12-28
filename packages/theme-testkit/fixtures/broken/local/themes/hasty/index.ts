import { defineTheme, type Theme } from "@moduler/storefront/theme";
import content from "./content/index.js";
import plain from "../../../../complete/local/themes/plain/index.js";

/** Forgets the links of the footer, and shows a text that it does not have. */
export default defineTheme<string>({
  ...(plain as unknown as Theme<string>),
  content,
  Layout: ({ children }) => children,
  Articles: ({ context }) => context.t("home.unknown"),
});
