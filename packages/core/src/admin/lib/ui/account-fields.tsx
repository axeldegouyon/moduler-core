import type { SchemaField } from "@modulerjs/config";
import { FormField } from "./components";
import { CheckField, readField, SchemaFormField } from "./schema-fields";
import { useText } from "./text";

/** A key of an account. Its value is never sent to the browser. */
export interface AccountKey {
  name: string;
  isRequired: boolean;
  is_set: boolean;
}

/** The names of the fields that hold a key, and of the box that takes one away. */
const keyField = (name: string) => `key.${name}`;
const removal = (name: string) => `remove-key.${name}`;

/** @returns A function that names what a module asks for; a module of another team names its own. */
export function useFieldName(): (key: string) => string {
  const { t, has, words } = useText();
  return (key) => {
    const text = `moduleField.${key}`;
    return has(text) ? t(text) : words(key.replaceAll(/([a-z])([A-Z])/g, "$1_$2"));
  };
}

/** What a module asks about its account. `readAccount` reads it back. */
export function AccountFields(props: {
  fields: SchemaField[];
  values: Record<string, unknown>;
  secrets: AccountKey[];
}) {
  const { fields, values, secrets } = props;
  const { t } = useText();
  const nameOf = useFieldName();
  return (
    <>
      {fields.map((field) => (
        <SchemaFormField
          key={field.key}
          field={field}
          label={nameOf(field.key)}
          value={values[field.key] ?? field.default ?? (field.type === "choices" ? [] : null)}
          currencies={[]}
        />
      ))}
      {secrets.map(({ name, isRequired, is_set }) => (
        <div key={name} className="flex flex-col gap-2">
          <FormField
            field={{
              name: keyField(name),
              label: nameOf(name),
              type: "password",
              autoComplete: "new-password",
              // An account can be completed later: turning the module on checks it.
              required: false,
              hint: t(is_set ? "keys.keep" : "keys.hint"),
            }}
          />
          {is_set && !isRequired && (
            <CheckField
              name={removal(name)}
              label={t("keys.remove", { name: nameOf(name) })}
              isChecked={false}
            />
          )}
        </div>
      ))}
    </>
  );
}

/**
 * Read an account back from its form.
 *
 * @param form The form.
 * @param account What was asked for.
 * @returns The settings, and only the keys that change: an empty one is taken away.
 */
export function readAccount(
  form: FormData,
  { fields, secrets }: { fields: SchemaField[]; secrets: readonly { name: string }[] },
): { settings: Record<string, unknown>; secrets: Record<string, string> } {
  const settings = fields.map((field) => [field.key, readField(form, field, [])] as const);
  const keys = secrets.flatMap(({ name }) => {
    if (form.has(removal(name))) return [[name, ""]];
    const value = String(form.get(keyField(name)) ?? "").trim();
    return value ? [[name, value]] : [];
  });
  return {
    settings: Object.fromEntries(settings.filter(([, value]) => value !== null)),
    secrets: Object.fromEntries(keys),
  };
}
