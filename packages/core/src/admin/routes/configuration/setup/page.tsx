import { defineRouteConfig } from "@medusajs/admin-sdk";
import { Text } from "@medusajs/ui";
import { LanguagesPanel, type LanguageState } from "../../../lib/setup/languages-panel";
import { RegionsPanel } from "../../../lib/setup/regions-panel";
import type { EditableSetup } from "../../../lib/setup/shared";
import { api, useAction, useApi } from "../../../lib/ui/api";
import { Ready } from "../../../lib/ui/components";
import { useText } from "../../../lib/ui/text";

interface SetupForm {
  setup: EditableSetup;
  languages: LanguageState[];
  supportedLanguages: string[];
  payments: { name: string; title: string }[];
}

/** Where the store sells, and in which languages. */
export default function SetupPage() {
  const { t } = useText();
  const loaded = useApi<SetupForm>("setup");
  const { isRunning, run } = useAction(loaded.reload);
  return (
    <div className="flex flex-col gap-3">
      <Text className="text-ui-fg-subtle">{t("setup.intro")}</Text>
      <Ready of={loaded}>
        {({ setup, languages, supportedLanguages, payments }) => {
          const save = (changes: Partial<EditableSetup>) =>
            run(
              () => api("setup", { method: "POST", body: { ...setup, ...changes } }),
              t("setup.saved"),
            );
          const shared = { setup, isRunning, save };
          return (
            <>
              <LanguagesPanel {...{ languages, supportedLanguages }} {...shared} />
              <RegionsPanel payments={payments} {...shared} />
            </>
          );
        }}
      </Ready>
    </div>
  );
}

export const config = defineRouteConfig({
  label: "menu.setup",
  translationNs: "moduler",
  rank: 3,
});
