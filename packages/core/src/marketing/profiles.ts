import type { MarketingGateway } from "@moduler/contracts";
import type { Customers } from "../customers/index.js";
import type { Events } from "../events/index.js";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db } from "../platform/database.js";
import { defineJob, type Queue } from "../platform/queue.js";
import { subjectOf } from "../platform/subject.js";

const DAY_MS = 86_400_000;
const LOT = 200;

/** Tells the marketing tool what someone chose. Tries for about a day. */
export const syncProfile = defineJob<{ customer_id: string; is_choice: boolean }>("sync-profile", {
  tries: 30,
});

/** An email that a visitor gives in a form. */
export interface CapturedContact {
  email: string;
  locale: string;
  subjectId: string;
  optIn: boolean;
  /** Where the email was given, such as `newsletter`. */
  source: string;
  policyVersion: string;
}

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "send">;
  customers: Pick<Customers, "ensure">;
  marketing: Pick<
    MarketingGateway,
    "identify" | "setSubscription" | "listOptOuts" | "listUnengaged"
  >;
  events: Pick<Events, "publish">;
}

/** Someone who accepted the offers. */
interface Subscriber {
  id: string;
  email: string;
  subject_id: string | null;
  marketing_opted_at: Date | null;
}

/** Keeps the marketing choices the same in the store and in the marketing tool. */
export class MarketingProfiles {
  /** @param deps The customers and the marketing tool. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Keep an email that a visitor gives, with the choice made with it.
   *
   * @param contact The email and the choice.
   */
  async capture(contact: CapturedContact): Promise<void> {
    const { changes, customers, events, queue } = this.deps;
    const { subjectId, locale, optIn, policyVersion, source } = contact;
    await changes.run(async (db) => {
      const id = await customers.ensure(db, {
        ...{ email: contact.email, locale, subject_id: subjectId },
      });
      // The last browser of someone without an account is the one that their reminders are about.
      // That of an account is only known once they sign in: anyone may type the email of another.
      await db
        .updateTable("customer")
        .set({ subject_id: subjectId, locale })
        .where("id", "=", id)
        .where("has_account", "=", false)
        .execute();
      // A box left empty does not take back an earlier agreement.
      if (optIn) await this.#choose(db, [id], true, policyVersion);
      await events.publish(
        {
          name: "contact.captured",
          subjectId,
          customerId: id,
          properties: { source, locale, opt_in: optIn },
        },
        db,
      );
      await queue.send(db, syncProfile, { customer_id: id, is_choice: optIn });
    });
  }

  /**
   * Tell the marketing tool what the store knows of someone.
   *
   * @param customerId The customer.
   * @param isChoice Whether they have just chosen.
   */
  async sync(customerId: string, isChoice: boolean): Promise<void> {
    const { db, marketing } = this.deps;
    const customer = await db
      .selectFrom("customer")
      .select(["email", "locale", "marketing_opt_in"])
      .where("id", "=", customerId)
      .where("deleted_at", "is", null)
      .executeTakeFirst();
    // They asked to be erased meanwhile.
    if (!customer) return;
    const { email, locale, marketing_opt_in: optIn } = customer;
    if (optIn === false) return marketing.setSubscription(email, false);
    await marketing.identify({
      ...{ email, locale: locale ?? "en" },
      ...(isChoice && optIn && { optIn }),
    });
  }

  /** Copy those who unsubscribed in the marketing tool to the store. */
  async syncOptOuts(): Promise<void> {
    const { db, marketing } = this.deps;
    for await (const people of this.#subscribers()) {
      const left = await marketing.listOptOuts(people.map(({ email }) => email));
      await this.#choose(db, idsAmong(people, left), false);
    }
  }

  /**
   * Stop the campaigns to those who have opened none for the period of the store.
   *
   * @param days The period.
   * @param now The current time.
   */
  async suppressUnengaged(days: number, now: Date = new Date()): Promise<void> {
    const { changes, marketing, events, queue } = this.deps;
    const since = new Date(now.getTime() - days * DAY_MS);
    // Someone who agreed again recently gets a full period.
    for await (const people of this.#subscribers(since)) {
      const emails = await marketing.listUnengaged(
        people.map(({ email }) => email),
        since,
      );
      const ids = idsAmong(people, emails);
      for (const { id, subject_id } of people.filter((person) => ids.includes(person.id))) {
        await changes.run(async (db) => {
          await this.#choose(db, [id], false);
          await events.publish(
            {
              name: "contact.suppressed",
              subjectId: subjectOf(subject_id, id),
              customerId: id,
              properties: { reason: "no_engagement" },
            },
            db,
          );
          await queue.send(db, syncProfile, { customer_id: id, is_choice: true });
        });
      }
    }
  }

  /** Save a choice of some customers. */
  async #choose(db: Db, ids: readonly string[], optIn: boolean, policy?: string): Promise<void> {
    if (ids.length === 0) return;
    const now = new Date();
    await db
      .updateTable("customer")
      .set({
        ...{ marketing_opt_in: optIn, updated_at: now },
        ...(optIn && { marketing_opted_at: now, marketing_policy_version: policy ?? null }),
      })
      .where("id", "=", anyOf(ids))
      .execute();
  }

  /** @param before Only those who accepted before then. @returns Those who accepted the offers, lot by lot. */
  async *#subscribers(before?: Date): AsyncGenerator<Subscriber[]> {
    let last = "";
    for (;;) {
      const people = await this.deps.db
        .selectFrom("customer")
        .select(["id", "email", "subject_id", "marketing_opted_at"])
        .where("marketing_opt_in", "=", true)
        .where("deleted_at", "is", null)
        .where("id", ">", last)
        .$if(before !== undefined, (query) => query.where("marketing_opted_at", "<", before!))
        .orderBy("id")
        .limit(LOT)
        .execute();
      if (people.length === 0) return;
      last = people.at(-1)!.id;
      yield people;
    }
  }
}

/** @param people Customers. @param emails Some of their emails, as a tool writes them. @returns Whose they are. */
function idsAmong(people: readonly Subscriber[], emails: readonly string[]): string[] {
  const named = new Set(emails.map((email) => email.toLowerCase()));
  return people.flatMap(({ id, email }) => (named.has(email) ? [id] : []));
}
