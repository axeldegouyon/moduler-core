import { Input, Textarea } from "@medusajs/ui";
import { Labelled } from "../ui/components";
import { useText } from "../ui/text";
import type { PageText } from "./page-text-fields";

/** What search engines show; the title and the description of the page stand in for them. */
export function PageSeoFields(props: {
  text: PageText;
  onChange: (changes: Partial<PageText>) => void;
}) {
  const { text, onChange } = props;
  const { t } = useText();
  return (
    <>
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
    </>
  );
}
