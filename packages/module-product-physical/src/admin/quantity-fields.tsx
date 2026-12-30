import { FormField } from "@moduler/sdk/admin";

/** Asks how many units of each line, with a field for each. */
export function QuantityFields(props: {
  lines: readonly { id: string; title: string; most: number }[];
  /** Whether everything is chosen at first. */
  isAll?: boolean;
}) {
  return props.lines.map(({ id, title, most }) => (
    <FormField
      key={id}
      field={{
        ...{ name: `line.${id}`, label: `${title} (${most})`, type: "number" },
        ...{ min: 0, max: most, step: 1, value: props.isAll ? most : 0 },
      }}
    />
  ));
}

/** @param values The form. @returns The units of each line. */
export const readQuantities = (values: Readonly<Record<string, string>>) =>
  Object.entries(values).flatMap(([name, value]) =>
    name.startsWith("line.") ? [{ id: name.slice("line.".length), quantity: Number(value) }] : [],
  );
