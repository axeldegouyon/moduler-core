import { defineRouteConfig } from "@medusajs/admin-sdk";
import { Text } from "@medusajs/ui";
import { useCallback, useState } from "react";
import { ApplyBar } from "../../../lib/setup/apply-bar";
import {
  inOrder,
  needsBuild,
  NO_CHANGES,
  type StoreChanges,
  type StoreModule,
  type Theme,
  usedAfter,
  withoutModule,
} from "../../../lib/setup/changes";
import { FamiliesPanels } from "../../../lib/setup/families-panels";
import { isBusy, PackagesPanel, usePackages } from "../../../lib/setup/packages-panel";
import { ThemesPanel } from "../../../lib/setup/themes-panel";
import { api, useAction, useApi } from "../../../lib/ui/api";
import { Ready } from "../../../lib/ui/components";
import { toBase64 } from "../../../lib/ui/files";
import { useText } from "../../../lib/ui/text";

/**
 * Send what waits to the store. What needs no build comes first: a module that is turned off can
 * then be removed.
 *
 * @param changes What waits.
 * @param onStep Called with what is left, after each change that worked.
 * @throws {Error} If one is refused; those before it are done.
 */
async function send(changes: StoreChanges, onStep: (left: StoreChanges) => void): Promise<void> {
  const post = <T,>(path: string, body: object) => api<T>(path, { method: "POST", body });
  let left = changes;
  for (const { module, ...body } of inOrder(changes)) {
    await post(`modules/${module.family}/${module.name}`, body);
    left = withoutModule(left, module);
    onStep(left);
  }
  if (changes.theme) {
    await post("themes", { name: changes.theme.name });
    left = { ...left, theme: null };
    onStep(left);
  }
  if (!needsBuild(changes)) return;
  const archives = [];
  for (const file of changes.archives) {
    const content = await toBase64(file);
    const { id } = await post<{ id: string }>("packages/archive", {
      ...{ name: file.name.slice(-120), content },
    });
    archives.push({ action: "install", archive: id });
  }
  const packages = changes.packages.map(({ folder: _folder, ...task }) => task);
  await post("packages", { action: "change", tasks: [...packages, ...archives] });
  onStep(NO_CHANGES);
}

/** The themes and the modules of the store. What is chosen waits for the button "Apply". */
export default function ModulesPage() {
  const { t } = useText();
  const modules = useApi<{ modules: StoreModule[] }>("modules");
  const themes = useApi<{ themes: Theme[] }>("themes");
  const { reload: reloadModules } = modules;
  const { reload: reloadThemes } = themes;
  const reload = useCallback(() => {
    reloadModules();
    reloadThemes();
  }, [reloadModules, reloadThemes]);
  const packages = usePackages(reload);
  const { isRunning, run } = useAction();
  const [changes, setChanges] = useState(NO_CHANGES);
  const apply = async () => {
    await run(
      () => send(changes, setChanges),
      t(needsBuild(changes) ? "packages.asked" : "changes.done"),
    );
    // Also after a refusal: some changes were done before it.
    reload();
    await packages.reload();
  };
  return (
    <div className="flex flex-col gap-3">
      <Text className="text-ui-fg-subtle">{t("modules.intro")}</Text>
      <Ready of={themes}>
        {(shown) => (
          <Ready of={modules}>
            {(known) => {
              // What the store works with again is not removed.
              const update = (next: StoreChanges) => {
                const used = usedAfter(next, known.modules, shown.themes);
                const isKept = ({ action, folder }: StoreChanges["packages"][number]) =>
                  action !== "remove" || !used.has(folder);
                setChanges({ ...next, packages: next.packages.filter(isKept) });
              };
              return (
                <>
                  <ThemesPanel
                    themes={shown.themes}
                    chosen={changes.theme}
                    isRunning={isRunning}
                    choose={(theme) => update({ ...changes, theme })}
                  />
                  <FamiliesPanels modules={known.modules} {...{ changes, isRunning, update }} />
                  {packages.state && (
                    <PackagesPanel
                      state={packages.state}
                      used={usedAfter(changes, known.modules, shown.themes)}
                      reload={() => void packages.reload()}
                      {...{ changes, isRunning, update }}
                    />
                  )}
                </>
              );
            }}
          </Ready>
        )}
      </Ready>
      <ApplyBar
        {...{ changes, isRunning, apply }}
        isBusy={isBusy(packages.state)}
        discard={() => setChanges(NO_CHANGES)}
      />
    </div>
  );
}

export const config = defineRouteConfig({
  label: "menu.modules",
  translationNs: "moduler",
  rank: 4,
});
