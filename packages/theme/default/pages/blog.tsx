import { Breadcrumbs } from "@modulerjs/storefront-kit";
import type { BlogProps } from "@modulerjs/storefront-kit/theme";
import { ArticleList } from "../parts/article-list.js";
import type { DefaultThemeText } from "../texts.js";

/** Every article, the most recent first. */
export function Blog({ context, articles }: BlogProps<DefaultThemeText>) {
  const { t } = context;
  return (
    <>
      <Breadcrumbs items={[{ name: t("blog.title"), path: "/blog" }]} />
      <h1>{t("blog.title")}</h1>
      <p className="lead">{t("blog.description")}</p>
      <ArticleList context={context} articles={articles} headingLevel={2} />
    </>
  );
}
