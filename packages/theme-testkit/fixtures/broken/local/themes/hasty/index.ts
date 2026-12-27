import { defineTheme, type Theme } from "@modulerjs/storefront/theme";
import content from "./content/index.js";
import plain from "../../../../complete/local/themes/plain/index.js";

/** Forgets the links of the footer, and shows a text that it does not have. */
export default defineTheme<string>({
  ...(plain as unknown as Theme<string>),
  content,
  Layout: ({ children }) => children,
  Blog: ({ context }) => context.t("home.unknown"),
});
