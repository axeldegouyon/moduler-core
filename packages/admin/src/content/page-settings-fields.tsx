import type { Media } from "../server";
import { MediaPicker } from "./media";
import { Button, Choice, Input, Labelled, Text, useText } from "../ui";

/** The value of a page without a role: a list cannot hold an empty one. */
export const NO_ROLE = "NO_ROLE";

/** What a page has once for every language, as the form holds it. */
export interface PageSettings {
  type: string;
  status: string;
  role: string;
  /** Separated by commas. */
  tags: string;
  /** The id of the main picture. */
  hero: string | null;
}

/** The type, the status, the role, the tags and the main picture of a page. */
export function PageSettingsFields(props: {
  values: PageSettings;
  roles: readonly string[];
  /** The addresses of the pictures, by id. */
  pictures: Readonly<Record<string, string>>;
  onChange: (changes: Partial<PageSettings>) => void;
  onPicture: (item: Media) => void;
}) {
  const { values, roles, pictures, onChange, onPicture } = props;
  const { t } = useText();
  return (
    <div className="grid gap-4 px-6 py-4 md:grid-cols-2">
      <Labelled label={t("pages.type")} hint={t("pages.typeHint")}>
        {() => (
          <Choice
            label={t("pages.type")}
            value={values.type}
            options={["ARTICLE", "LEGAL", "PAGE"]}
            onChange={(type) => onChange({ type, ...(type === "ARTICLE" && { role: NO_ROLE }) })}
          />
        )}
      </Labelled>
      <Labelled label={t("common.status")}>
        {() => (
          <Choice
            label={t("common.status")}
            value={values.status}
            options={["DRAFT", "PUBLISHED"]}
            onChange={(status) => onChange({ status })}
          />
        )}
      </Labelled>
      {values.type !== "ARTICLE" && (
        <Labelled label={t("pages.role")} hint={t("pages.roleHint")}>
          {() => (
            <Choice
              label={t("pages.role")}
              value={values.role}
              options={[NO_ROLE, ...roles]}
              onChange={(role) => onChange({ role })}
            />
          )}
        </Labelled>
      )}
      <Labelled label={t("pages.tags")} hint={t("pages.tagsHint")}>
        {(id) => (
          <Input
            id={id}
            value={values.tags}
            maxLength={800}
            onChange={({ target }) => onChange({ tags: target.value })}
          />
        )}
      </Labelled>
      <div className="flex flex-col items-start gap-2">
        <Text isStrong>{t("pages.hero")}</Text>
        {values.hero && <img src={pictures[values.hero]} alt="" className="max-h-40 rounded-lg" />}
        <div className="flex gap-2">
          <MediaPicker
            button={t("media.choose")}
            onChoose={(item) => {
              onPicture(item);
              onChange({ hero: item.id });
            }}
          />
          {values.hero && (
            <Button variant="transparent" onClick={() => onChange({ hero: null })}>
              {t("pages.removeHero")}
            </Button>
          )}
        </div>
        <Text isSmall isSubtle>
          {t("pages.heroHint")}
        </Text>
      </div>
    </div>
  );
}
