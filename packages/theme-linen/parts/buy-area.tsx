import {
  BuyButtons,
  DeliveryEstimate,
  type Product,
  SelectedPrice,
  StickyBuyBar,
  TrustBar,
  VariantPicker,
  VolumeTiers,
} from "@moduler/storefront";
import type { ThemeContext } from "@moduler/storefront/theme";
import type { LinenText } from "../content/index.ts";

/** Everything needed to buy, in the order that answers a shopper's questions. */
export function BuyArea(props: { context: ThemeContext<LinenText>; product: Product }) {
  const { context, product } = props;
  return (
    <div className="buy-area">
      <SelectedPrice />
      <VariantPicker />
      <VolumeTiers />
      <context.Slot name="product.options" product={product} />
      <TrustBar paymentMethods={context.paymentMethods} />
      <DeliveryEstimate />
      <StickyBuyBar>
        <BuyButtons />
      </StickyBuyBar>
    </div>
  );
}
