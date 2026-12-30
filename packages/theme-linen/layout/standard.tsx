import type { LayoutProps } from "@moduler/storefront/theme";
import type { LinenText } from "../content/index.ts";
import { Footer } from "./footer.tsx";
import { Header } from "./header.tsx";

/** The pages people browse, with the whole navigation. */
export function StandardLayout({ context, children }: LayoutProps<LinenText>) {
  return (
    <>
      <Header context={context} />
      <context.Slot name="layout.top" />
      <main id="content" tabIndex={-1}>
        {children}
      </main>
      <Footer context={context} />
    </>
  );
}
