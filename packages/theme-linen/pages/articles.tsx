import { Breadcrumbs } from "@moduler/storefront";
import type { ArticlesProps } from "@moduler/storefront/theme";
import { ArticleList } from "../parts/article-list.tsx";
import type { LinenText } from "../content/index.ts";

/** Every article, the most recent first. */
export function Articles({ context, articles }: ArticlesProps<LinenText>) {
  const { t } = context;
  return (
    <>
      <Breadcrumbs items={[{ name: t("articles.title"), path: "/article" }]} />
      <h1>{t("articles.title")}</h1>
      <p className="lead">{t("articles.description")}</p>
      <ArticleList context={context} articles={articles} headingLevel={2} />
    </>
  );
}
