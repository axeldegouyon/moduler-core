import { type Job, type JobWithMetadata, PgBoss, fromKysely } from "pg-boss";
import type { Db } from "./database.js";

/** Where a job waits. The jobs of a lane never wait for those of another. */
type Lane = "work" | "expire";
/** How many jobs of a lane one process does at the same time. */
const AT_ONCE: Record<Lane, number> = { work: 8, expire: 1 };
/** An import changes thousands of products: one refresh is enough for all of them. */
const EXPIRE_BATCH = 500;

/** A kind of work, done after the answer or tried again until it works. */
export interface JobKind<Data extends object> {
  name: string;
  lane: Lane;
  /** How many times it is tried. The waits between them grow from half a minute to an hour. */
  tries: number;
  /** Only there for the types. */
  data?: Data;
}

/**
 * Name a kind of work.
 *
 * @param name Its name, which the jobs that wait in the database keep.
 * @param options How many times it is tried, 12 by default: about 6 hours.
 * @returns The kind.
 */
export function defineJob<Data extends object>(
  name: string,
  { tries = 12, lane = "work" }: { tries?: number; lane?: Lane } = {},
): JobKind<Data> {
  return { name, tries, lane };
}

/** What a job does. */
export interface JobHandler {
  kind: JobKind<object>;
  /** @param all What the jobs are about: one, except in the lane that gathers them. */
  run(all: object[]): Promise<void>;
  /** Called once it was tried for the last time. */
  onFailure?(data: object, error: Error): Promise<void>;
}

/**
 * Say what the jobs of a kind do.
 *
 * @param kind A kind of job.
 * @param run What one does. When it throws, it is tried again.
 * @param onFailure What follows its last try.
 * @returns The handler.
 */
export function jobOf<Data extends object>(
  kind: JobKind<Data>,
  run: (data: Data) => Promise<unknown>,
  onFailure?: (data: Data, error: Error) => Promise<void>,
): JobHandler {
  return {
    kind,
    run: async ([data]) => void (await run(data as Data)),
    ...(onFailure && { onFailure: (data, error) => onFailure(data as Data, error) }),
  };
}

/** Work that comes back at a time of the day. */
export interface Task {
  name: string;
  /** Minute, hour, day, month, day of the week, in the time zone of the store. */
  cron: string;
  run(): Promise<unknown>;
}

interface Message {
  kind: string;
  data: object;
}

interface Dependencies {
  url: string;
  logger: {
    info(message: string): void;
    error(message: unknown, context?: object): void;
  };
  /** Finds what a job does. It is asked each time: a setting may have changed it. */
  handler: (kind: string) => JobHandler | undefined;
  tasks: () => readonly Task[];
}

/** The work that waits. It is in the database, so a job is written in the same transaction as what it follows. */
export class Queue {
  readonly #boss: PgBoss;

  /** @param deps The database, and what the jobs do. */
  constructor(private readonly deps: Dependencies) {
    this.#boss = new PgBoss({
      connectionString: deps.url,
      application_name: "moduler-queue",
      max: 4,
      useListenNotify: true,
      persistWarnings: false,
    });
    this.#boss.on("error", (error) => deps.logger.error(error));
  }

  /** Prepare the tables of the queue. */
  async open(): Promise<void> {
    await this.#boss.start();
    for (const lane of Object.keys(AT_ONCE)) {
      if (await this.#boss.getQueue(lane)) continue;
      await this.#boss.createQueue(lane, {
        notify: true,
        expireInSeconds: 1800,
        // What a job holds may name a person: it does not stay.
        deleteAfterSeconds: 86_400,
      });
    }
  }

  /**
   * Ask for some work.
   *
   * @param db The transaction that it follows: the job exists only if this one succeeds.
   * @param kind What to do.
   * @param data What it is about: ids only, because it is written in the database.
   * @param after When to start; at once by default.
   */
  async send<Data extends object>(
    db: Db,
    kind: JobKind<Data>,
    data: Data,
    after?: Date,
  ): Promise<void> {
    await this.sendAll(db, kind, [data], after);
  }

  /** @see {@link send} */
  async sendAll<Data extends object>(
    db: Db,
    kind: JobKind<Data>,
    all: readonly Data[],
    after?: Date,
  ): Promise<void> {
    if (all.length === 0) return;
    await this.#boss.insert(
      kind.lane,
      all.map((data) => ({
        data: { kind: kind.name, data } satisfies Message,
        retryLimit: kind.tries - 1,
        retryDelay: 30,
        retryBackoff: true,
        retryDelayMax: 3600,
        ...(after && { startAfter: after }),
      })),
      { db: fromKysely(db) },
    );
  }

  /**
   * Start to work.
   *
   * @param timeZone The one of the store, for what comes back at a time of the day.
   */
  async work(timeZone: string): Promise<void> {
    await this.plan(timeZone);
    await this.#boss.work<Message>(
      "work",
      { localConcurrency: AT_ONCE.work, includeMetadata: true, pollingIntervalSeconds: 5 },
      async ([job]) => {
        if (job) await this.#run([job as JobWithMetadata<Message>]);
      },
    );
    await this.#boss.work<Message>(
      "expire",
      { batchSize: EXPIRE_BATCH, includeMetadata: true, pollingIntervalSeconds: 5 },
      async (jobs) => this.#run(jobs as JobWithMetadata<Message>[]),
    );
  }

  /** @param timeZone The one of the store, in which the tasks have their hours. */
  async plan(timeZone: string): Promise<void> {
    const wanted = new Map(this.deps.tasks().map((task) => [task.name, task.cron]));
    for (const { key } of await this.#boss.getSchedules("work")) {
      if (!wanted.has(key)) await this.#boss.unschedule("work", key);
    }
    for (const [name, cron] of wanted) {
      const message: Message = { kind: `task:${name}`, data: {} };
      // The next hour is soon enough for a task that failed.
      await this.#boss.schedule("work", cron, message, { tz: timeZone, key: name, retryLimit: 0 });
    }
  }

  /**
   * Do at once everything that waits, for the tests and the commands.
   *
   * @param isLate Whether to do also what waits for a later time.
   * @returns How many jobs failed.
   */
  async drain(isLate = false): Promise<number> {
    let failures = 0;
    for (const lane of ["work", "expire"] as const) {
      for (;;) {
        const jobs = (await this.#boss.fetch<Message>(lane, {
          batchSize: lane === "expire" ? EXPIRE_BATCH : 1,
          includeMetadata: true,
          ignoreStartAfter: isLate,
        })) as JobWithMetadata<Message>[];
        if (jobs.length === 0) break;
        const ids = jobs.map(({ id }) => id);
        try {
          await this.#run(jobs);
          await this.#boss.complete(lane, ids);
        } catch (error) {
          failures += 1;
          await this.#boss.fail(lane, ids, { message: (error as Error).message });
          if (isLate) break;
        }
      }
    }
    return failures;
  }

  /** Finish the jobs that run, then stop. */
  async close(): Promise<void> {
    await this.#boss.stop({ graceful: true, timeout: 20_000 });
  }

  /** @param jobs One job, or those that are done together. */
  async #run(jobs: JobWithMetadata<Message>[]): Promise<void> {
    const [first] = jobs;
    if (!first) return;
    const { kind } = first.data;
    const about = { job: kind, attempt: first.retryCount + 1 };
    try {
      if (kind.startsWith("task:")) {
        await this.deps
          .tasks()
          .find(({ name }) => `task:${name}` === kind)
          ?.run();
        return;
      }
      const handler = this.deps.handler(kind);
      if (!handler) throw new Error("Nothing does this kind of job any more");
      await handler.run(jobs.map((job: Job<Message>) => job.data.data));
    } catch (error) {
      this.deps.logger.error(error, about);
      if (first.retryCount >= first.retryLimit) {
        const { onFailure } = this.deps.handler(kind) ?? {};
        for (const { data } of jobs) await onFailure?.(data.data, error as Error);
      }
      throw error;
    }
  }
}
