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
     * Delete it: for a module, its account with its keys, the events that were for it and its
     * tables; for a theme, the texts and the pictures that no other theme of the store shows.
     * It deletes nothing when the operator keeps the data.
     */
    remove(): Promise<void>;
  };
  /**
   * Only for `remove`: whether the operator removes the code alone, and wants to find everything
   * again if the package comes back. A script that deletes something by itself looks at it first.
   */
  keepsData: boolean;
  /**
   * Run SQL in the database of the store. The tables that a module creates go in a schema of its
   * own, such as `module_payment_stripe`: they cannot have the name of a table of the store, and
   * go together when the data is removed.
   *
   * @param statement The statement, with `$1`, `$2`… for the values.
   * @param values The values.
   * @returns The rows.
   */
  query<Row = Record<string, unknown>>(
    statement: string,
    values?: readonly unknown[],
  ): Promise<Row[]>;
}

/** What a package does in the database when it comes, or when it goes. */
export type PackageScript = (context: ScriptContext) => Promise<void>;

/**
 * Describe a script of a module or of a theme. `install.ts` and `remove.ts` export the result by
 * default. `install` runs at each deployment, so it changes nothing when everything is there.
 * `remove` runs when the package goes, with its data or without.
 *
 * @param script What it does.
 * @returns The same function.
 */
export function defineScript(script: PackageScript): PackageScript {
  return script;
}
