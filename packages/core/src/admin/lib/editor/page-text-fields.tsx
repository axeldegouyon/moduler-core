import { Input, Textarea } from "@medusajs/ui";
import { Labelled } from "../ui/components";
import { useText } from "../ui/text";
import { MarkdownField } from "./markdown-field";
import type { MediaItem } from "./media";
import { PageSeoFields } from "./page-seo-fields";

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
  onPicture: (item: MediaItem) => void;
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
      <PageSeoFields text={text} onChange={onChange} />
    </div>
  );
}
