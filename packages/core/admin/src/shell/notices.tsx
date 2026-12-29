import { Bell } from "lucide-react";
import { useState } from "react";
import type { Notice } from "../server";
import { Button, Drawer, Ready, Text, useApi, useText } from "../ui";

/** The last alert that the operator has seen, in this browser. */
const SEEN = "moduler.notice";

/** What the store told the operators, with a mark on what is new. */
export function Notices() {
  const { t, dateTime } = useText();
  const loaded = useApi<{ notices: Notice[] }>("notices");
  const [isOpen, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => localStorage.getItem(SEEN));
  const last = loaded.data?.notices[0]?.id;
  const isNew = last !== undefined && last !== seen;
  const turn = (isOpening: boolean) => {
    setOpen(isOpening);
    if (isOpening) loaded.reload();
    if (last) {
      localStorage.setItem(SEEN, last);
      setSeen(last);
    }
  };
  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={turn}
      title={t("notices.title")}
      trigger={
        <Button
          variant="transparent"
          className="relative"
          aria-label={t(isNew ? "notices.new" : "notices.title")}
        >
          <Bell size={18} aria-hidden />
          {isNew && <span className="bg-danger absolute top-1 right-1.5 size-2 rounded-full" />}
        </Button>
      }
    >
      <Ready of={loaded}>
        {({ notices }) =>
          notices.length === 0 ? (
            <Text className="text-subtle px-6 py-4">{t("notices.none")}</Text>
          ) : (
            <ul className="divide-line divide-y">
              {notices.map(({ id, title, description, created_at }) => (
                <li key={id} className="flex flex-col gap-1 px-6 py-3">
                  <Text isStrong>{title}</Text>
                  {description && <Text className="break-words">{description}</Text>}
                  <Text isSmall isSubtle>
                    {dateTime(created_at)}
                  </Text>
                </li>
              ))}
            </ul>
          )
        }
      </Ready>
    </Drawer>
  );
}
