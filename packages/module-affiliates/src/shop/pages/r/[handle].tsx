import type { ModulePageAbout, ModulePageProps } from "@moduler/storefront/shop";
import type { OwnText } from "../../store.ts";
import { AffiliateLanding } from "../../welcome.tsx";

export const page: ModulePageAbout<OwnText> = { title: "affiliate.shop", isPrivate: true };

/** The page of an affiliate link. */
export default function LandingPage({ params }: ModulePageProps<OwnText>) {
  return <AffiliateLanding handle={params.handle!} />;
}
