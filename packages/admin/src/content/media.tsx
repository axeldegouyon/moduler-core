import { type ReactNode, useState } from "react";
import type { Media, MediaList } from "../server";
import {
  Button,
  Drawer,
  FileButton,
  Input,
  Pager,
  post,
  Ready,
  Text,
  toBase64,
  useAction,
  useApi,
  useText,
  useWindowList,
} from "../ui";

const PAGE = 24;

/** A button that adds pictures to the library, one after the other. */
function UploadButton({ onDone }: { onDone: () => void }) {
  const { t } = useText();
  const { isRunning, run } = useAction(onDone);
  const upload = async (files: File[]) => {
    for (const file of files) {
      await post("media", { name: file.name.slice(-120), content: await toBase64(file) });
    }
  };
  return (
    <FileButton
      button={t("media.add")}
      accept="image/jpeg,image/png,image/webp"
      isMultiple
      isRunning={isRunning}
      onFiles={(files) => run(() => upload(files), t("media.added"))}
    />
  );
}

/** The pictures of the library, with a search and a button to add some. */
export function MediaGrid(props: {
  /** What is shown below each picture. */
  children: (item: Media, locales: string[], reload: () => void) => ReactNode;
}) {
  const { t } = useText();
  const list = useWindowList(PAGE);
  const loaded = useApi<MediaList>(`media?${list.query}`);
  return (
    <div className="divide-line divide-y">
      <div className="flex flex-wrap items-center gap-3 px-6 py-3">
        <Input
          type="search"
          className="max-w-72"
          aria-label={t("common.search")}
          placeholder={t("common.search")}
          value={list.value("q")}
          maxLength={200}
          onChange={({ target }) => list.search({ q: target.value })}
        />
        <UploadButton onDone={loaded.reload} />
        <Text isSmall isSubtle>
          {t("media.hint")}
        </Text>
      </div>
      <Ready of={loaded}>
        {({ media, locales, count }) => (
          <>
            {media.length === 0 && (
              <Text isSubtle className="px-6 py-4">
                {t("media.none")}
              </Text>
            )}
            <ul className="grid empty:hidden grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4 px-6 py-4">
              {media.map((item) => (
                <li key={item.id} className="flex min-w-0 flex-col gap-2">
                  <img
                    src={item.url}
                    alt={Object.values(item.alt)[0] ?? ""}
                    loading="lazy"
                    className="bg-page aspect-square w-full rounded-lg object-contain"
                  />
                  {props.children(item, locales, loaded.reload)}
                </li>
              ))}
            </ul>
            <Pager list={list} count={count} />
          </>
        )}
      </Ready>
    </div>
  );
}

/** A button that opens the library to choose a picture. */
export function MediaPicker(props: { button: string; onChoose: (item: Media) => void }) {
  const { t } = useText();
  const [isOpen, setOpen] = useState(false);
  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={setOpen}
      title={t("media.choose")}
      trigger={<Button>{props.button}</Button>}
    >
      <MediaGrid>
        {(item) => (
          <Button
            aria-label={t("media.chooseOne", { name: item.name })}
            onClick={() => {
              props.onChoose(item);
              setOpen(false);
            }}
          >
            {t("common.choose")}
          </Button>
        )}
      </MediaGrid>
    </Drawer>
  );
}
