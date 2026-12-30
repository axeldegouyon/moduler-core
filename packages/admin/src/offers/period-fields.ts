import { type Field, localMoment, momentOf, type Texts } from "../ui";
/**
 * List the fields that say when an offer starts and ends.
 *
 * @param t Writes the texts.
 * @param timeZone The one of the store.
 * @param period When it counts today.
 * @returns The fields. `readPeriod` reads them back.
 */
export function periodFields(
  t: Texts["t"],
  timeZone: string,
  period?: { starts_at: string | null; ends_at: string | null },
): Field[] {
  return (["starts_at", "ends_at"] as const).map((name) => ({
    ...{ name, type: "datetime-local", required: false },
    label: t(name === "starts_at" ? "offers.startsAt" : "offers.endsAt"),
    value: localMoment(period?.[name] ?? null, timeZone),
    hint: t("offers.timeZone", { zone: timeZone }),
  }));
}

/** @param values The form. @param timeZone The one of the store. @returns When the offer counts. */
export const readPeriod = (values: Readonly<Record<string, string>>, timeZone: string) => ({
  starts_at: momentOf(values.starts_at, timeZone),
  ends_at: momentOf(values.ends_at, timeZone),
});
