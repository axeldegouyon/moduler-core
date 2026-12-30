import {
  Breadcrumbs,
  BundleContent,
  BundleUpsell,
  Claims,
  Gallery,
  ProductProvider,
  RelatedProducts,
  SafetyInfo,
} from "@moduler/storefront";
import type { ProductProps } from "@moduler/storefront/theme";
import { BuyArea } from "../parts/buy-area.tsx";
import { ProductStory } from "../parts/product-story.tsx";
import type { LinenText } from "../content/index.ts";

/** A product, from what it changes for the customer to the proof and the related products. */
export function StandardProduct(props: ProductProps<LinenText>) {
  const { context, product, related, bundle, parts } = props;
  const { Slot } = context;
  const [category] = product.categories;
  return (
    <>
      <Breadcrumbs
        items={[
          ...(category ? [{ name: category.name, path: `/categories/${category.path}` }] : []),
          { name: product.title, path: `/products/${product.path}` },
        ]}
      />
      <ProductProvider product={product}>
        <div className="product" id="buy">
          <Gallery images={product.images} title={product.title} />
          <div>
            <h1>{product.title}</h1>
            {product.subtitle && <p className="lead">{product.subtitle}</p>}
            <Slot name="product.summary" product={product} />
            <BuyArea context={context} product={product} />
            {bundle && <BundleUpsell bundle={bundle} />}
          </div>
        </div>
        <Slot name="product.story" productId={product.id} />
        <section className="product-text">
          <p>{product.description}</p>
          <Claims claims={product.claims} />
          <BundleContent bundle={product} products={parts} />
          <SafetyInfo safety={product.safety} />
        </section>
        <ProductStory context={context} />
      </ProductProvider>
      <Slot name="product.after" productId={product.id} />
      <RelatedProducts products={related} />
    </>
  );
}
