import { type ModulePageAbout, type ModulePageProps, SignInPage } from "@moduler/sdk/storefront";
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
