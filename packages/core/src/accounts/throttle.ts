import { createHmac } from "node:crypto";
import { deriveKey } from "../platform/crypto.js";
import { type Db, lockKey } from "../platform/database.js";
import { networkOf } from "../platform/network.js";

/** Failures that anyone may make, when they look for the right password. */
const FREE_FAILURES = 5;
const FIRST_WAIT_SECONDS = 5;
const MAX_WAIT_SECONDS = 15 * 60;
/** An account is never locked: whoever knows its email could keep its owner out. */
const MAX_HOLD_SECONDS = 10;
const FORGET_SECONDS = 60 * 60;
const FREE_EMAILS = 3;
const FIRST_EMAIL_WAIT_SECONDS = 60;

/** What someone may guess: an account, or the order of somebody else. */
export type GuardedArea = "sign-in" | "lookup";

export interface Attempt {
  area: GuardedArea;
  ip: string;
  /** The account that is tried, when it is known. */
  email?: string;
}

interface Verdict {
  /** Seconds during which nothing is tried; 0 when the attempt is accepted. */
  refusedForSeconds: number;
  /** Seconds to wait before the answer. */
  holdSeconds: number;
}

/**
 * Compute a wait that doubles after each failure.
 *
 * @param failures The failures so far.
 * @param free Those that cost nothing.
 * @param first The first wait, in seconds.
 * @param max The longest one.
 * @returns The seconds to wait.
 */
export function growingWait(failures: number, free: number, first: number, max: number): number {
  return failures < free ? 0 : Math.min(first * 2 ** Math.min(failures - free, 30), max);
}

/**
 * Slows down whoever guesses, on every server at once. An address is refused; an account only
 * answers later.
 */
export class SignInGuard {
  /** @param deps The database, and the secret that hides who is counted. */
  constructor(private readonly deps: { db: Db; secret: string }) {}

  /**
   * Count an attempt before it is made: several at once cannot all be free.
   *
   * @param attempt Who tries what.
   * @param now The moment.
   * @returns Whether it may be made, and how late its answer comes.
   */
  async enter({ area, ip, email }: Attempt, now: Date = new Date()): Promise<Verdict> {
    const { waitSeconds } = await this.#count(
      this.#key(area, "ip", networkOf(ip)),
      (failures) => growingWait(failures, FREE_FAILURES, FIRST_WAIT_SECONDS, MAX_WAIT_SECONDS),
      now,
    );
    if (waitSeconds > 0) return { refusedForSeconds: waitSeconds, holdSeconds: 0 };
    if (!email) return { refusedForSeconds: 0, holdSeconds: 0 };
    const { failures } = await this.#count(this.#key(area, "email", email), () => 0, now);
    return {
      refusedForSeconds: 0,
      holdSeconds: growingWait(failures, FREE_FAILURES, 1, MAX_HOLD_SECONDS),
    };
  }

  /** @param attempt One that succeeded: it does not count. */
  async release({ area, ip, email }: Attempt): Promise<void> {
    // One failure less, not none: an attacker with an account of their own would start afresh.
    const keys = [
      this.#key(area, "ip", networkOf(ip)),
      ...(email ? [this.#key(area, "email", email)] : []),
    ];
    for (const key of keys) {
      await this.deps.db
        .updateTable("sign_in_throttle")
        .set((row) => ({ failures: row.fn("greatest", [row("failures", "-", 1), row.lit(0)]) }))
        .where("key", "=", key)
        .execute();
    }
  }

  /**
   * Tell whether another link may be sent, so that nobody fills the mailbox of somebody else.
   *
   * @param email The address.
   * @param now The moment.
   * @returns Whether it may.
   */
  async mayEmail(email: string, now: Date = new Date()): Promise<boolean> {
    const { waitSeconds } = await this.#count(
      this.#key("link", "email", email),
      (sent) => growingWait(sent, FREE_EMAILS, FIRST_EMAIL_WAIT_SECONDS, MAX_WAIT_SECONDS),
      now,
    );
    return waitSeconds === 0;
  }

  /** @param before Forget what is older. */
  async purge(before: Date): Promise<void> {
    await this.deps.db
      .deleteFrom("sign_in_throttle")
      .where("last_attempt_at", "<", before)
      .execute();
  }

  /** @param key What is counted. @param waitAfter The wait after some failures. @param now The moment. @returns The failures before this one, and the wait that is left. */
  #count(
    key: string,
    waitAfter: (failures: number) => number,
    now: Date,
  ): Promise<{ failures: number; waitSeconds: number }> {
    return this.deps.db.transaction().execute(async (db) => {
      await lockKey(db, `sign_in_throttle:${key}`);
      const row = await db
        .selectFrom("sign_in_throttle")
        .select(["failures", "last_attempt_at"])
        .where("key", "=", key)
        .executeTakeFirst();
      const elapsed = row ? (now.getTime() - row.last_attempt_at.getTime()) / 1000 : 0;
      const wait = waitAfter(row?.failures ?? 0);
      const failures = !row || elapsed > wait + FORGET_SECONDS ? 0 : row.failures;
      if (failures > 0 && elapsed < wait) {
        return { failures, waitSeconds: Math.ceil(wait - elapsed) };
      }
      const values = { failures: failures + 1, last_attempt_at: now };
      await db
        .insertInto("sign_in_throttle")
        .values({ key, ...values })
        .onConflict((conflict) => conflict.column("key").doUpdateSet(values))
        .execute();
      return { failures, waitSeconds: 0 };
    });
  }

  /** @param area What is tried. @param kind What the value is. @param value An address or an email. @returns Its key, which tells nobody what it is. */
  #key(area: string, kind: "ip" | "email", value: string): string {
    const hash = createHmac("sha256", deriveKey(this.deps.secret, "sign-in-throttle"))
      .update(value.trim().toLowerCase())
      .digest("hex");
    return `${area}:${kind}:${hash}`;
  }
}
