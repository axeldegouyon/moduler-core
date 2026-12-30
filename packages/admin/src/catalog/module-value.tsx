/** The start of the name of the fields that belong to a module. */
const MODULE = "module.";

/** What a module keeps of the variant of a form, which sends it with the rest. */
export function ModuleValue({ name, value }: { name: string; value: Record<string, unknown> }) {
  return <input type="hidden" name={`${MODULE}${name}`} value={JSON.stringify(value)} />;
}

/**
 * Read what {@link ModuleValue} left in a form.
 *
 * @param entries The names and the values of its fields.
 * @returns What each module keeps, by its name.
 */
export const readModuleValues = (
  entries: readonly (readonly [string, string])[],
): Record<string, Record<string, unknown>> =>
  Object.fromEntries(
    entries.flatMap(([name, value]) =>
      name.startsWith(MODULE)
        ? [[name.slice(MODULE.length), JSON.parse(value) as Record<string, unknown>]]
        : [],
    ),
  );
