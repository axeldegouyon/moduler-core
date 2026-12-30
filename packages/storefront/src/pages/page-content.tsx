import { fillPageSettings, partsOfPage, type StorefrontConfig } from "@moduler/contracts";
import { publicPath, readAddress } from "@moduler/contracts/browser";
import Link from "next/link";
import { MDXRemote } from "next-mdx-remote/rsc";
import { type ComponentProps, Fragment } from "react";
import remarkGfm from "remark-gfm";
import { ContactForm } from "../components/forms.js";
import { Picture } from "../components/picture.js";
import { ProductGrid } from "../components/products.js";
import type { Catalog } from "../data/catalog.js";
import type { Page } from "./page-library.js";
import { mediaIdOf, onlyPlainMarkdown } from "./plain-markdown.js";
import { settingText } from "./setting-text.js";

/** How many products of a category a page shows. */
const PRODUCTS = 4;

/**
 * Renders the content of a page: plain Markdown, where nothing can be executed, the products it
 * names, and the form of the contact page.
 *
 * @param props The page, the catalog its products come from, and the config its settings come from.
 */
export function PageContent(props: { page: Page; catalog: Catalog; config: StorefrontConfig }) {
  const { page, catalog, config } = props;
  return (
    <>
      {partsOfPage(page.source).map((part, index) => (
        <Fragment key={index}>
          {"category" in part ? (
            <CategoryProducts handle={part.category} catalog={catalog} locale={page.locale} />
          ) : (
            <WrittenContent source={part.text} page={page} config={config} />
          )}
        </Fragment>
      ))}
      {page.role === "contact" && <ContactForm />}
    </>
  );
}

/** Some products of a category; nothing when the category no longer exists. */
async function CategoryProducts(props: { handle: string; catalog: Catalog; locale: string }) {
  const { handle, catalog, locale } = props;
  const category = (await catalog.listCategories(locale)).find((one) => one.handle === handle);
  if (!category) return null;
  const { products } = await catalog.listProducts(locale, {
    categoryId: category.id,
    limit: PRODUCTS,
  });
  return <ProductGrid products={products} />;
}

/** A text in Markdown, with the settings it names and the pictures of its page. */
function WrittenContent(props: { source: string; page: Page; config: StorefrontConfig }) {
  const { source, page, config } = props;
  const write = (name: string) =>
    settingText(config, name, page.locale).replace(/[\\`*_[\]<>|]/g, "\\$&");
  return (
    <MDXRemote
      source={fillPageSettings(source, write)}
      components={{
        a: linkIn(page.locale, config),
        img: ({ src, alt }: ComponentProps<"img">) => {
          const picture = page.media[mediaIdOf(src) ?? ""];
          if (!picture) return null;
          const { url, width, height } = picture;
          return (
            <Picture
              src={url}
              alt={alt || picture.alt}
              width={width}
              height={height}
              sizes="(min-width: 42rem) 42rem, 100vw"
            />
          );
        },
      }}
      options={{ mdxOptions: { format: "md", remarkPlugins: [remarkGfm, onlyPlainMarkdown] } }}
    />
  );
}

/**
 * Make the component of the links of a page.
 *
 * @param locale The language of the page.
 * @param config The languages of the store.
 * @returns The component. A link that names no language stays in the one of the page.
 */
function linkIn(locale: string, config: StorefrontConfig) {
  return function PageLink({ href = "", ...props }: ComponentProps<"a">) {
    if (!href.startsWith("/")) return <a href={href} {...props} />;
    const isNamed = config.locales.includes(href.split("/")[1]!);
    const target = isNamed ? href : publicPath(config, locale, readAddress(config, href).path);
    return <Link href={target} {...props} />;
  };
}
