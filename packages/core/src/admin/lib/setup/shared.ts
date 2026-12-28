import type { StoreSetup } from "@moduler/config";

/** The setup of the store, without its id, which never changes, nor its theme, which is a module. */
export type EditableSetup = Omit<StoreSetup, "id" | "theme">;

/** What each part of the page receives. */
export interface SetupPanelProps {
  setup: EditableSetup;
  isRunning: boolean;
  /** Replace a part of the setup; false when it was refused. */
  save: (changes: Partial<EditableSetup>) => Promise<boolean>;
}

/**
 * Name a country, a language or a currency in the language of the operator.
 *
 * @param language The operator's language.
 * @param type What is named.
 * @param code Its code.
 * @returns The name, or the code when it has none.
 */
export function nameOf(
  language: string,
  type: "region" | "language" | "currency",
  code: string,
): string {
  try {
    const names = new Intl.DisplayNames(language, { type });
    return names.of(type === "language" ? code : code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}
