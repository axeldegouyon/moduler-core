import { SignInPage } from "@moduler/storefront";
import type { ModulePageAbout, ModulePageProps } from "@moduler/storefront/shop";
import type { OwnText } from "../../store.ts";

export const page: ModulePageAbout<OwnText> = { title: "affiliate.signIn", isPrivate: true };

/** Sign in as an affiliate. */
export default function AffiliateSignIn({ context }: ModulePageProps<OwnText>) {
  return (
    <div className="narrow">
      <h1>{context.t("affiliate.signIn")}</h1>
      <SignInPage path="affiliates/sign-in" nextPath="/affiliates" />
    </div>
  );
}
