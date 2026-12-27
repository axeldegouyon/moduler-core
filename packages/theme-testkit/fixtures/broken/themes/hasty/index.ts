import { defineTheme, type Theme } from "@modulerjs/storefront-kit/theme";
import plain from "../../../complete/themes/plain/index.js";

/** Forgets the links of the footer, and shows a text that the store does not have. */
export default defineTheme<string>({
  ...(plain as unknown as Theme<string>),
  Layout: ({ children }) => children,
  Blog: ({ context }) => context.t("home.unknown"),
});
