import { BundleContent, Gallery, ProductProvider, SafetyInfo } from "@moduler/storefront";
import type { LandingProps } from "@moduler/storefront/theme";
import { BuyArea } from "../parts/buy-area.tsx";
import { ProductStory } from "../parts/product-story.tsx";
import type { LinenText } from "../content/index.ts";

/** The landing page of a bundle, for emails and other warm traffic, with one thing to do. */
export function Landing(props: LandingProps<LinenText>) {
  const { context, bundle, parts } = props;
  const { Slot } = context;
  const [first] = bundle.variants[0]?.components ?? [];
  return (
    <ProductProvider product={bundle}>
      <div className="product" id="buy">
        <Gallery images={bundle.images} title={bundle.title} />
        <div>
          <h1>{bundle.title}</h1>
          {bundle.subtitle && <p className="lead">{bundle.subtitle}</p>}
          <Slot name="product.summary" product={bundle} />
          <BuyArea context={context} product={bundle} />
        </div>
      </div>
      <BundleContent bundle={bundle} products={parts} />
      <ProductStory context={context} />
      {first && <Slot name="product.after" productId={first.product_id} />}
      <SafetyInfo safety={bundle.safety} />
    </ProductProvider>
  );
}
