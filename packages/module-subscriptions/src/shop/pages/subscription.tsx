import type { ModulePageAbout, ModulePageProps } from "@moduler/storefront/shop";
import type { OwnText } from "../store.ts";
import { LinkedSubscription } from "../subscriptions.tsx";

export const page: ModulePageAbout<OwnText> = { title: "subscription.title", isPrivate: true };

/** One subscription, opened by the link of an email. */
export default function SubscriptionPage({ context }: ModulePageProps<OwnText>) {
  return (
    <div className="narrow">
      <h1>{context.t("subscription.title")}</h1>
      <LinkedSubscription />
    </div>
  );
}
