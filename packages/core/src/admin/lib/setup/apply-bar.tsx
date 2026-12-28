import { Button, Text, usePrompt } from "@medusajs/ui";
import { useEffect, useRef } from "react";
import { useBlocker } from "react-router-dom";
import { useLeaveWarning } from "../ui/components";
import { useText } from "../ui/text";
import { hasChanges, needsBuild, NONE, type StoreChanges } from "./changes";
import { shortName } from "./packages-panel";

/** Asks before the operator goes elsewhere while something waits, in the admin or out of it. */
function useStay(isNeeded: boolean) {
  const { t } = useText();
  const prompt = usePrompt();
  const blocker = useBlocker(isNeeded);
  const isAsking = useRef(false);
  useLeaveWarning(isNeeded);
  useEffect(() => {
    if (blocker.state !== "blocked" || isAsking.current) return;
    isAsking.current = true;
    void prompt({
      title: t("changes.leaveTitle"),
      description: t("changes.leaveText"),
      confirmText: t("changes.leave"),
      cancelText: t("common.cancel"),
    }).then((isSure) => {
      isAsking.current = false;
      if (isSure) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker, prompt, t]);
}

/** @returns A function that says each change in a few words. */
function useSummary(): (changes: StoreChanges) => string[] {
  const { t } = useText();
  const familyOf = (family: string) => t(`moduleFamily.${family}` as "moduleFamily.email");
  return ({ modules, theme, packages, archives }) => [
    ...modules.map(({ module, is_active: isOn }) => {
      if (module.name === NONE) return t("changes.none", { name: familyOf(module.family) });
      // Every family has its own sandbox, with the same name.
      const name = module.isSandbox ? `${module.title} (${familyOf(module.family)})` : module.title;
      if (isOn === module.is_active) return t("changes.account", { name });
      return t(isOn ? "changes.on" : "changes.off", { name });
    }),
    ...(theme ? [t("changes.theme", { name: theme.title })] : []),
    ...packages.map(({ action, name, withData }) =>
      t(withData ? "changes.removeData" : `changes.${action}`, { name: shortName(name) }),
    ),
    ...archives.map(({ name }) => t("changes.install", { name })),
  ];
}

/** Says what waits and what it does to the store, and applies it. It stays at the bottom. */
export function ApplyBar(props: {
  changes: StoreChanges;
  isRunning: boolean;
  /** Whether the server still works on a change: it takes one at a time. */
  isBusy: boolean;
  apply: () => Promise<unknown>;
  discard: () => void;
}) {
  const { changes, isRunning, isBusy, apply, discard } = props;
  const { t } = useText();
  const summary = useSummary();
  const isEmpty = !hasChanges(changes);
  const isBuild = needsBuild(changes);
  useStay(!isEmpty);
  return (
    <div
      className="shadow-elevation-flyout bg-ui-bg-base sticky bottom-0 flex flex-wrap items-center justify-between gap-4 rounded-lg px-6 py-4"
      role="region"
      aria-label={t("changes.title")}
    >
      <div className="flex max-w-3xl flex-col gap-1" role="status">
        <Text size="small" weight="plus">
          {isEmpty ? t("changes.empty") : summary(changes).join(" · ")}
        </Text>
        {!isEmpty && (
          <Text size="xsmall" className={isBuild ? "text-ui-tag-orange-text" : "text-ui-fg-subtle"}>
            {t(isBuild ? "changes.build" : "changes.direct")}
          </Text>
        )}
        {changes.theme && (
          <Text size="xsmall" className="text-ui-fg-subtle">
            {t("setup.useThemeText")}
          </Text>
        )}
      </div>
      <div className="flex gap-2">
        <Button size="small" variant="secondary" disabled={isEmpty || isRunning} onClick={discard}>
          {t("changes.discard")}
        </Button>
        <Button
          size="small"
          disabled={isEmpty || (isBuild && isBusy)}
          isLoading={isRunning}
          onClick={apply}
        >
          {t("changes.apply")}
        </Button>
      </div>
    </div>
  );
}
