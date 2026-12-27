/** What a script of a module or of a theme works with. All of it is one transaction. */
export interface ScriptContext {
  /** What Moduler itself keeps about the package. */
  data: {
    /**
     * Write it, unless it is there: for a module, its account, turned off; for a theme, the choice
     * of this one, when the store does not have the theme that it shows.
     */
    add(): Promise<void>;
    /**
     * Delete it: for a module, its account with its keys, and the events that were for it; for a
     * theme, the texts and the pictures that no other theme of the store shows.
     */
    remove(): Promise<void>;
  };
  /**
   * Run SQL in the database of the store, for a package with tables of its own.
   *
   * @param statement The statement, with a `?` for each value.
   * @param values The values.
   * @returns The rows.
   */
  query<Row = Record<string, unknown>>(
    statement: string,
    values?: readonly unknown[],
  ): Promise<Row[]>;
}

/** What a package does in the database when it comes, or when it goes with its data. */
export type PackageScript = (context: ScriptContext) => Promise<void>;

/**
 * Describe a script of a module or of a theme. `install.ts` and `remove.ts` export the result by
 * default. `install` runs at each deployment, so it changes nothing when everything is there.
 *
 * @param script What it does.
 * @returns The same function.
 */
export function defineScript(script: PackageScript): PackageScript {
  return script;
}
