import { AddToCart, ProductProvider } from "@modulerjs/storefront-kit";
import type {
  AfterPurchaseProps,
  BlogProps,
  CategoryProps,
  ContentProps,
  HomeProps,
  LandingProps,
  LayoutProps,
  LogoProps,
  ProductProps,
  ThemeContext,
} from "@modulerjs/storefront-kit/theme";

const LEGAL = ["/withdrawal", "/order-status", "/privacy-request", "/account", "/blog"];

type Item = { path: string; title: string };

function Links({ context, items }: { context: ThemeContext; items: Item[] }) {
  return items.map(({ path, title }) => (
    <a key={path} href={context.href(path)}>
      {title}
    </a>
  ));
}

const productItems = (products: { handle: string; title: string }[]) =>
  products.map(({ handle, title }) => ({ path: `/products/${handle}`, title }));
const pageItems = (pages: { slug: string; title: string }[]) =>
  pages.map(({ slug, title }) => ({ path: `/${slug}`, title }));

export const Logo = ({ context }: LogoProps) => <b>{context.config.identity.name}</b>;

export function Layout({ context, children }: LayoutProps) {
  const items = [
    { path: "/", title: "Home" },
    ...LEGAL.map((path) => ({ path, title: path })),
    ...context.categories.map(({ handle, name }) => ({
      path: `/categories/${handle}`,
      title: name,
    })),
    ...pageItems(context.pages.filter((page) => page.footer)),
  ];
  return (
    <>
      <Logo context={context} />
      <main id="content">{children}</main>
      <Links context={context} items={items} />
    </>
  );
}

export const Home = ({ context, products, articles }: HomeProps) => (
  <>
    <h1>Home</h1>
    <Links context={context} items={[...productItems(products), ...pageItems(articles)]} />
  </>
);

export const Blog = ({ context, articles }: BlogProps) => (
  <Links context={context} items={pageItems(articles)} />
);

export const Content = ({ context, page, suggestions, children }: ContentProps) => (
  <>
    <article>
      <h1>{page.title}</h1>
      {page.hero && <img src={page.hero.url} alt={page.hero.alt} />}
      {children}
    </article>
    <Links context={context} items={pageItems(suggestions)} />
  </>
);

export const Product = ({ product }: ProductProps) => (
  <ProductProvider product={product}>
    <h1>{product.title}</h1>
    <AddToCart />
  </ProductProvider>
);

export const Landing = ({ bundle }: LandingProps) => (
  <ProductProvider product={bundle}>
    <h1>{bundle.title}</h1>
    <AddToCart />
  </ProductProvider>
);

export const Category = ({ context, category, products }: CategoryProps) => (
  <>
    <h1>{category.name}</h1>
    <Links context={context} items={productItems(products)} />
  </>
);

export const AfterPurchase = ({ context, products }: AfterPurchaseProps) => (
  <Links context={context} items={productItems(products)} />
);
