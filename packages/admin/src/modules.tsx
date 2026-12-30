import { type ComponentType, lazy, Suspense } from "react";
import { useStore } from "./account/session";
import type { AdminEntry, AdminSlots } from "./entry";

/** A module of the store, with what it adds. */
export interface InstalledEntry {
  /** Its folder in `local/modules/`. */
  folder: string;
  entry: AdminEntry;
}

/** A part of a page, by the module that adds it. */
type Part = { folder: string; name: string; Component: ComponentType<object> };

let installed: readonly InstalledEntry[] = [];
let parts: readonly Part[] = [];

/** @param modules The modules that the admin was built with. It is called once, before the pages. */
export function installModules(modules: readonly InstalledEntry[]): void {
  installed = modules;
  parts = modules.flatMap(({ folder, entry: { slots = {} } }) =>
    Object.entries(slots).map(([name, load]) => ({
      folder,
      name,
      Component: lazy(load as () => Promise<{ default: ComponentType<object> }>),
    })),
  );
}

/** @returns The modules that the admin was built with. */
export const installedModules = (): readonly InstalledEntry[] => installed;

/** What the modules that are turned on add to a core page. */
export function Slot<Name extends keyof AdminSlots>(props: { name: Name } & AdminSlots[Name]) {
  const { name, ...given } = props;
  const { features } = useStore();
  return parts
    .filter((part) => part.name === name && features.includes(part.folder))
    .map(({ folder, Component }) => (
      <Suspense key={folder}>
        <Component {...given} />
      </Suspense>
    ));
}
