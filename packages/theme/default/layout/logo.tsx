import type { LogoProps } from "@modulerjs/storefront-kit/theme";
import type { DefaultThemeText } from "../texts.js";

/** The name of the store. Replace it with a picture for a store that has a logo. */
export function Logo({ context }: LogoProps<DefaultThemeText>) {
  return <span className="site-name">{context.config.identity.name}</span>;
}
