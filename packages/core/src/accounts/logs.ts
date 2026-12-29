import type { Selectable } from "kysely";
import { sql } from "kysely";
import { anywhere, type Db, json } from "../platform/database.js";
import { newId } from "../platform/ids.js";
import type { AuditLogTable, AuthLogTable } from "./tables.js";

export type AuditRow = Selectable<AuditLogTable>;
export type AuthRow = Selectable<AuthLogTable>;

/** What an operator did, or was refused. */
export type AuditEntry = Pick<AuditRow, "actor_type" | "actor_id" | "action" | "outcome"> & {
  actor_email?: string | null;
  resource_id?: string | null;
  /** The names of the fields, never their values. */
  changes?: string[];
};
/** A sign-in, or one that failed. */
export type AuthEntry = Pick<AuthRow, "actor_type" | "method" | "outcome"> & {
  email?: string;
  ip?: string;
  device?: string;
};
export interface LogSearch {
  q?: string;
  outcome?: string;
  from?: Date;
  /** Not included. */
  to?: Date;
  limit: number;
  offset: number;
}

const MAX_EMAIL = 254;
const MAX_DEVICE = 300;

/** Who did what, and who signed in. The database refuses to change a row. */
export class ActivityLog {
  /** @param deps The database, and where a failure is written. */
  constructor(
    private readonly deps: { db: Db; logger: { error(message: string, context?: object): void } },
  ) {}

  /** @param entry What was done. A failure to write it never stops the work. */
  async recordChange(entry: AuditEntry): Promise<void> {
    const { actor_type, actor_id, action, outcome } = entry;
    await this.#keep(`${action} by ${actor_id}`, () =>
      this.deps.db
        .insertInto("audit_log")
        .values({
          ...{ id: newId("audit"), actor_type, actor_id, action, outcome },
          actor_email: entry.actor_email ?? null,
          resource_id: entry.resource_id ?? null,
          changes: json(entry.changes ?? []),
          occurred_at: new Date(),
        })
        .execute(),
    );
  }

  /** @param entry A sign-in, or one that failed. */
  async recordSignIn({ email, ip, device, ...entry }: AuthEntry): Promise<void> {
    // People paste their password in the wrong field: only what looks like an email is kept.
    const address = email?.trim().toLowerCase();
    const isEmail = address !== undefined && /^[^\s@]+@[^\s@]+$/.test(address);
    await this.#keep(`${entry.method} ${entry.outcome}`, () =>
      this.deps.db
        .insertInto("auth_log")
        .values({
          ...{ id: newId("auth"), ...entry },
          email: isEmail ? address.slice(0, MAX_EMAIL) : null,
          ip_address: ip || null,
          device: device?.slice(0, MAX_DEVICE) ?? null,
          occurred_at: new Date(),
        })
        .execute(),
    );
  }

  /** @param search What to look for. @returns The changes, the last one first, and how many there are. */
  async findChanges(search: LogSearch): Promise<{ changes: AuditRow[]; count: number }> {
    const { q: text } = search;
    const found = this.deps.db
      .selectFrom("audit_log")
      .$if(Boolean(text), (query) =>
        query.where((row) =>
          row.or([
            row("actor_email", "ilike", anywhere(text!)),
            row("action", "ilike", anywhere(text!)),
            row("resource_id", "=", text!),
          ]),
        ),
      )
      .$if(Boolean(search.outcome), (query) =>
        query.where("outcome", "=", search.outcome as AuditRow["outcome"]),
      )
      .$if(Boolean(search.from), (query) => query.where("occurred_at", ">=", search.from!))
      .$if(Boolean(search.to), (query) => query.where("occurred_at", "<", search.to!));
    const [changes, { count }] = await Promise.all([
      found
        .selectAll()
        .orderBy("occurred_at", "desc")
        .limit(search.limit)
        .offset(search.offset)
        .execute(),
      found.select(sql<number>`count(*)`.as("count")).executeTakeFirstOrThrow(),
    ]);
    return { changes, count };
  }

  /** @param search What to look for. @returns The sign-ins, the last one first, and how many there are. */
  async findSignIns(search: LogSearch): Promise<{ sign_ins: AuthRow[]; count: number }> {
    const { q: text } = search;
    const found = this.deps.db
      .selectFrom("auth_log")
      .$if(Boolean(text), (query) =>
        query.where((row) =>
          row.or([row("email", "ilike", anywhere(text!)), row("ip_address", "=", text!)]),
        ),
      )
      .$if(Boolean(search.outcome), (query) =>
        query.where("outcome", "=", search.outcome as AuthRow["outcome"]),
      )
      .$if(Boolean(search.from), (query) => query.where("occurred_at", ">=", search.from!))
      .$if(Boolean(search.to), (query) => query.where("occurred_at", "<", search.to!));
    const [sign_ins, { count }] = await Promise.all([
      found
        .selectAll()
        .orderBy("occurred_at", "desc")
        .limit(search.limit)
        .offset(search.offset)
        .execute(),
      found.select(sql<number>`count(*)`.as("count")).executeTakeFirstOrThrow(),
    ]);
    return { sign_ins, count };
  }

  /** @param before Delete what is older. */
  async purge(before: { audit: Date; auth: Date }): Promise<void> {
    const { db } = this.deps;
    await db.deleteFrom("audit_log").where("occurred_at", "<", before.audit).execute();
    await db.deleteFrom("auth_log").where("occurred_at", "<", before.auth).execute();
  }

  /** @param what What is written, for the log of the server. @param write Writes it. */
  async #keep(what: string, write: () => Promise<unknown>): Promise<void> {
    try {
      await write();
    } catch (error) {
      this.deps.logger.error(`The activity log missed: ${what}`, {
        cause: (error as Error).message,
      });
    }
  }

  /** @param email Someone. @returns Their sign-ins. Those of the operators belong to the security of the store. */
  signInsOf(email: string) {
    return this.deps.db
      .selectFrom("auth_log")
      .selectAll()
      .where("email", "=", email)
      .where("actor_type", "!=", "user")
      .orderBy("occurred_at")
      .execute();
  }

  /** @param db The transaction that erases someone. @param email Their address. */
  async forget(db: Db, email: string): Promise<void> {
    await db
      .deleteFrom("auth_log")
      .where("email", "=", email)
      .where("actor_type", "!=", "user")
      .execute();
  }
}
