import type { StoreConfig } from "@moduler/config";
import { type TextValues, translator } from "@moduler/languages";
import { type AlertName, adminTextsFor } from "@moduler/languages/admin";
import type { Emails } from "../emails/index.js";
import type { Db } from "../platform/database.js";
import { dayIn } from "../platform/day.js";
import { newId } from "../platform/ids.js";

const DAY_MS = 86_400_000;

/**
 * Tell whether an alert about the same thing is due again.
 *
 * @param alertedAt When it was last raised.
 * @param now The time.
 * @returns True once a day.
 */
export function isAlertDue(alertedAt: Date | null, now: Date): boolean {
  return !alertedAt || now.getTime() - alertedAt.getTime() >= DAY_MS;
}

interface Dependencies {
  db: Db;
  emails: Pick<Emails, "send">;
  logger: { error(message: string, context?: object): void };
  config: Pick<StoreConfig, "identity" | "defaultLocale">;
}

/** Tells the operators what they have to do: in the admin, by email and in the logs. */
export class Alerts {
  /** @param deps Where the alerts go. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Raise an alert. The same one is shown once a day.
   *
   * @param name What happened.
   * @param values What its text shows.
   * @param db The transaction that it follows; at once by default.
   */
  async raise(name: AlertName, values: TextValues = {}, db: Db = this.deps.db): Promise<void> {
    const { emails, logger, config } = this.deps;
    const { identity, defaultLocale } = config;
    const english = alertText("en", name, values);
    logger.error(`Operator alert: ${english.title}`, { alert: english.description });
    const alert = alertText(defaultLocale, name, values);
    const day = dayIn(identity.timeZone, new Date());
    const key = `alert:${alert.title}:${alert.description}:${day}`;
    await db
      .insertInto("operator_notice")
      .values({ id: newId("notice"), key, ...alert })
      .onConflict((conflict) => conflict.column("key").doNothing())
      .execute();
    await emails.send(db, {
      template: "operator_alert",
      to: identity.supportEmail,
      locale: defaultLocale,
      idempotencyKey: key,
      data: { ...alert },
    });
  }

  /** @param limit How many. @returns The last alerts, for the bell of the admin. */
  async list(limit = 50) {
    return this.deps.db
      .selectFrom("operator_notice")
      .select(["id", "title", "description", "created_at"])
      .orderBy("created_at", "desc")
      .limit(limit)
      .execute();
  }

  /** @param before Delete the alerts that are older. */
  async purge(before: Date): Promise<void> {
    await this.deps.db.deleteFrom("operator_notice").where("created_at", "<", before).execute();
  }
}

/** @param locale A language. @param name An alert. @param values Its values. @returns Its words. */
function alertText(locale: string, name: AlertName, values: TextValues) {
  const t = translator(adminTextsFor(locale), locale);
  return { title: t(`alert.${name}.title`), description: t(`alert.${name}.text`, values) };
}
