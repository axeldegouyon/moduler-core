import type { ModulePageAbout, ModulePageProps } from "@moduler/storefront/shop";
import { ReviewForm } from "../review-form.tsx";
import type { OwnText } from "../store.ts";

export const page: ModulePageAbout<OwnText> = { title: "reviews.formTitle", isPrivate: true };

/** The review form, opened by the link of an email. */
export default function ReviewPage({ context }: ModulePageProps<OwnText>) {
  return (
    <div className="narrow">
      <h1>{context.t("reviews.formTitle")}</h1>
      <ReviewForm />
    </div>
  );
}
