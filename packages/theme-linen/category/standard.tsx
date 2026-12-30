import { Breadcrumbs, Pagination, ProductGrid } from "@moduler/sdk/storefront";
import type { CategoryProps } from "@moduler/sdk/theme";
import type { LinenText } from "../content/index.ts";

/** One page of the products of a category. */
export function StandardCategory(props: CategoryProps<LinenText>) {
  const { category, products, page, pageCount } = props;
  const path = `/categories/${category.path}`;
  const { parent } = category;
  return (
    <>
      <Breadcrumbs
        items={[
          ...(parent ? [{ name: parent.name, path: `/categories/${parent.path}` }] : []),
          { name: category.name, path },
        ]}
      />
      <h1>{category.name}</h1>
      {category.description && <p className="lead">{category.description}</p>}
      <ProductGrid products={products} priorityCount={4} headingLevel={2} />
      <Pagination path={path} page={page} pageCount={pageCount} />
    </>
  );
}
