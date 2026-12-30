import type { ModulePageAbout, ModulePageProps } from "@moduler/storefront/shop";
import { AffiliatePortal } from "../../portal.tsx";
import type { OwnText } from "../../store.ts";

export const page: ModulePageAbout<OwnText> = { title: "affiliate.totals", isPrivate: true };

/** What an affiliate earned, and how they are paid. */
export default function PortalPage({ context }: ModulePageProps<OwnText>) {
  return (
    <div className="narrow">
      <h1>{context.t("affiliate.totals")}</h1>
      <AffiliatePortal />
    </div>
  );
}
