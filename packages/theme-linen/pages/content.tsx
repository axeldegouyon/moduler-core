import { Breadcrumbs, formatDate, Picture } from "@moduler/storefront";
import type { ContentProps } from "@moduler/storefront/theme";
import { ArticleList } from "../parts/article-list.tsx";
import type { LinenText } from "../content/index.ts";

/** A legal page, an article or any other page. */
export function Content(props: ContentProps<LinenText>) {
  const { context, page, suggestions, children } = props;
  const { t, locale } = context;
  const trail = [
    ...(page.kind === "article" ? [{ name: t("articles.title"), path: "/article" }] : []),
    { name: page.title, path: `/${page.slug}` },
  ];
  return (
    <>
      <Breadcrumbs items={trail} />
      <article className="prose">
        <h1>{page.title}</h1>
        {page.kind === "article" && page.publishedAt && (
          <p className="article-date">
            <time dateTime={page.publishedAt}>{formatDate(page.publishedAt, locale, true)}</time>
          </p>
        )}
        {page.hero && (
          <Picture
            src={page.hero.url}
            alt={page.hero.alt}
            width={page.hero.width}
            height={page.hero.height}
            className="article-hero"
            sizes="(min-width: 42rem) 42rem, 100vw"
            loading="eager"
            fetchPriority="high"
          />
        )}
        {children}
        {page.tags.length > 0 && (
          <ul className="article-tags">
            {page.tags.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
        )}
      </article>
      {suggestions.length > 0 && (
        <section>
          <h2>{t("articles.more")}</h2>
          <ArticleList context={context} articles={suggestions} headingLevel={3} />
        </section>
      )}
    </>
  );
}
