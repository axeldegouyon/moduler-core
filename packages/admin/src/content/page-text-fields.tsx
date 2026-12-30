import { MarkdownField } from "./markdown-field";
import type { Media } from "../server";
import { Input, Labelled, Textarea, useText } from "../ui";

/** A page in one language, as the form holds it. */
export interface PageText {
  title: string;
  path: string;
  description: string;
  content: string;
  seo_title: string;
  seo_description: string;
}

/** The fields of a page in one language. */
export function PageTextFields(props: {
  text: PageText;
  /** Its address, with `…` in the place of its path. */
  address: string;
  pictures: Readonly<Record<string, string>>;
  onChange: (changes: Partial<PageText>) => void;
  onPicture: (item: Media) => void;
}) {
  const { text, address, pictures, onChange, onPicture } = props;
  const { t } = useText();
  return (
    <div className="flex flex-col gap-4">
      <Labelled label={t("pages.title")}>
        {(id) => (
          <Input
            id={id}
            required
            maxLength={120}
            value={text.title}
            onChange={({ target }) => onChange({ title: target.value })}
          />
        )}
      </Labelled>
      <Labelled label={`${t("pages.path")} (${address})`} hint={t("pages.pathHint")}>
        {(id) => (
          <Input
            id={id}
            maxLength={100}
            value={text.path}
            onChange={({ target }) => onChange({ path: target.value })}
          />
        )}
      </Labelled>
      <Labelled label={t("pages.description")} hint={t("pages.descriptionHint")}>
        {(id) => (
          <Textarea
            id={id}
            rows={2}
            maxLength={320}
            value={text.description}
            onChange={({ target }) => onChange({ description: target.value })}
          />
        )}
      </Labelled>
      <MarkdownField
        value={text.content}
        pictures={pictures}
        onChange={(content) => onChange({ content })}
        onPicture={onPicture}
      />
      {/* The title and the summary of the page stand in for these two. */}
      <Labelled label={t("pages.seoTitle")} hint={t("seo.titleHint")}>
        {(id) => (
          <Input
            id={id}
            maxLength={120}
            placeholder={text.title}
            value={text.seo_title}
            onChange={({ target }) => onChange({ seo_title: target.value })}
          />
        )}
      </Labelled>
      <Labelled label={t("pages.seoDescription")} hint={t("seo.descriptionHint")}>
        {(id) => (
          <Textarea
            id={id}
            rows={2}
            maxLength={320}
            placeholder={text.description}
            value={text.seo_description}
            onChange={({ target }) => onChange({ seo_description: target.value })}
          />
        )}
      </Labelled>
    </div>
  );
}
