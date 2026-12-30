import {
  type ByLanguage,
  type StoreConfig,
  textsFor,
  type TextValues,
  translator,
} from "@moduler/contracts";
import type { Emails } from "../emails/index.js";
import { type AlertName, ALERTS } from "../i18n/index.js";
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

/** The texts of the alerts of an owner: `name.title` and `name.text`. */
export type AlertTexts = ByLanguage<Readonly<Record<string, string>>>;

interface Dependencies {
  db: Db;
  emails: Pick<Emails, "send">;
  logger: { error(message: string, context?: object): void };
  config: Pick<StoreConfig, "identity" | "defaultLocale">;
}

/** Tells the operators what they have to do: in the admin, by email and in the logs. */
export class Alerts<Name extends string = AlertName> {
  /** @param deps Where the alerts go. @param texts What they say; those of the core by default. */
  constructor(
    private readonly deps: Dependencies,
    private readonly texts: AlertTexts = ALERTS,
  ) {}

  /** @param texts What a module alerts about. @returns What raises its alerts. */
  of(texts: AlertTexts): Alerts<string> {
    return new Alerts(this.deps, texts);
  }

  /**
   * Raise an alert. The same one is shown once a day.
   *
   * @param name What happened.
   * @param values What its text shows.
   * @param db The transaction that it follows; at once by default.
   */
  async raise(name: Name, values: TextValues = {}, db: Db = this.deps.db): Promise<void> {
    const { emails, logger, config } = this.deps;
    const { identity, defaultLocale } = config;
    const english = this.#write("en", name, values);
    logger.error(`Operator alert: ${english.title}`, { alert: english.description });
    const alert = this.#write(defaultLocale, name, values);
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

  /** @param locale A language. @param name An alert. @param values Its values. @returns Its words. */
  #write(locale: string, name: string, values: TextValues) {
    const t = translator(textsFor(this.texts, locale), locale);
    return { title: t(`${name}.title`), description: t(`${name}.text`, values) };
  }
}
