import { LanguagesPanel } from "./languages-panel";
import { RegionsPanel } from "./regions-panel";
import type { EditableSetup } from "./shared";
import { useStore } from "../account/session";
import type { SetupForm } from "../server";
import { Page, post, Ready, useAction, useApi, useText } from "../ui";

/** Where the store sells, and in which languages. */
export function SetupPage() {
  const { t } = useText();
  const loaded = useApi<SetupForm>("setup");
  const { reload } = useStore();
  const { isRunning, run } = useAction(() => {
    loaded.reload();
    reload();
  });
  return (
    <Page title={t("menu.setup")} intro={t("setup.intro")}>
      <Ready of={loaded}>
        {({ setup, languages, supportedLanguages, payments }) => {
          const save = (changes: Partial<EditableSetup>) =>
            run(() => post("setup", { ...setup, ...changes }), t("setup.saved"));
          const shared = { setup, isRunning, save };
          return (
            <>
              <LanguagesPanel {...{ languages, supportedLanguages }} {...shared} />
              <RegionsPanel payments={payments} {...shared} />
            </>
          );
        }}
      </Ready>
    </Page>
  );
}
