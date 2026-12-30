import type { StoreSetup } from "@moduler/contracts";

/** The setup of the store, without its id, which never changes, nor its theme, which is a module. */
export type EditableSetup = Omit<StoreSetup, "id" | "theme">;

/** What each part of the page receives. */
export interface SetupPanelProps {
  setup: EditableSetup;
  isRunning: boolean;
  /** Replace a part of the setup; false when it was refused. */
  save: (changes: Partial<EditableSetup>) => Promise<boolean>;
}
