import { ReferralNotice } from "@modulerjs/storefront-kit";
import type { LayoutProps } from "@modulerjs/storefront-kit/theme";
import type { DefaultThemeText } from "../texts.js";
import { Footer } from "./footer.js";
import { Header } from "./header.js";

/** The pages people browse, with the whole navigation. */
export function StandardLayout({ context, children }: LayoutProps<DefaultThemeText>) {
  return (
    <>
      <Header context={context} />
      <ReferralNotice />
      <main id="content" tabIndex={-1}>
        {children}
      </main>
      <Footer context={context} />
    </>
  );
}
