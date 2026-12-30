import type { Media } from "../server";
import { MediaGrid } from "./media";
import {
  ConfirmButton,
  FormDrawer,
  Page,
  Panel,
  post,
  remove,
  Text,
  useAction,
  useText,
} from "../ui";

/** What is known of a picture, and what can be done with it. */
function MediaDetails(props: { item: Media; locales: string[]; reload: () => void }) {
  const { item, locales, reload } = props;
  const { t } = useText();
  const { run } = useAction(reload);
  const pages = [...new Set(item.used_by.map(({ title }) => title))].join(", ");
  return (
    <>
      <Text isStrong className="truncate" title={item.name}>
        {item.name}
      </Text>
      <Text isSmall isSubtle>
        {item.width && `${item.width} × ${item.height}`}
        <br />
        {pages ? t("media.usedBy", { pages }) : t("media.unused")}
        {Object.keys(item.alt).length === 0 && (
          <>
            <br />
            {t("media.notDescribed")}
          </>
        )}
      </Text>
      <div className="flex flex-wrap gap-2">
        <FormDrawer
          button={t("media.describe")}
          title={item.name}
          description={t("media.describeText")}
          fields={locales.map((locale) => ({
            ...{ name: locale, label: t("media.alt", { locale }) },
            ...{ value: item.alt[locale], required: false },
          }))}
          onSubmit={(alt) => run(() => post(`media/${item.id}`, { alt }), t("media.described"))}
        />
        <ConfirmButton
          button={t("common.delete")}
          title={t("media.delete")}
          description={t("media.deleteText")}
          disabled={item.used_by.length > 0}
          onConfirm={() => run(() => remove(`media/${item.id}`), t("media.deleted"))}
        />
      </div>
    </>
  );
}

/** Every picture of the library. */
export function MediaPage() {
  const { t } = useText();
  return (
    <Page title={t("menu.media")}>
      <Panel>
        <MediaGrid>
          {(item, locales, reload) => (
            <MediaDetails item={item} locales={locales} reload={reload} />
          )}
        </MediaGrid>
      </Panel>
    </Page>
  );
}
