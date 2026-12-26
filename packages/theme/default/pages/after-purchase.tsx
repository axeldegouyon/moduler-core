import { RelatedProducts } from "@modulerjs/storefront-kit";
import type { AfterPurchaseProps } from "@modulerjs/storefront-kit/theme";
import { UsageSteps } from "../parts/usage-steps.js";
import type { DefaultThemeText } from "../texts.js";

/** Says how to use the products, and suggests one that goes with them. */
export function AfterPurchase({ context, products }: AfterPurchaseProps<DefaultThemeText>) {
  const { t } = context;
  return (
    <>
      <UsageSteps context={context} title={t("confirmation.howTitle")} />
      <RelatedProducts products={products} title={t("confirmation.next")} />
    </>
  );
}
