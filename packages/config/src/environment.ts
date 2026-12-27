type Env = Readonly<Record<string, string | undefined>>;

/** What a store cannot start without. Everything else is in its database. */
const REQUIRED = [
  "DATABASE_URL",
  "JWT_SECRET",
  "COOKIE_SECRET",
  "MODULER_SIGNING_SECRET",
  "MODULER_ENCRYPTION_KEY",
] as const;

/** Raised at the start when the environment of a store is incomplete. */
export class EnvironmentError extends Error {
  /** One line per variable. */
  readonly problems: readonly string[];

  /** @param problems One line per variable. */
  constructor(problems: readonly string[]) {
    super(`Invalid environment:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
    this.name = "EnvironmentError";
    this.problems = problems;
  }
}

/**
 * Check that a store has what it needs to start.
 *
 * @param env The environment.
 * @throws {EnvironmentError} If a variable is missing or empty; the message names each one.
 */
export function assertEnvironment(env: Env): void {
  const missing = REQUIRED.filter((name) => !env[name]?.trim());
  if (missing.length > 0) {
    throw new EnvironmentError(missing.map((name) => `${name}: is not set`));
  }
}

/**
 * Read the host name customers type.
 *
 * @param env The environment.
 * @returns The value of `STORE_DOMAIN`; the development server when it is empty.
 * @throws {EnvironmentError} If it is not a host name.
 */
export function storeDomain(env: Env): string {
  const domain = env.STORE_DOMAIN?.trim() || "localhost:3000";
  if (!/^(localhost(:\d+)?|([a-z0-9-]+\.)+[a-z]{2,})$/.test(domain)) {
    throw new EnvironmentError(["STORE_DOMAIN: must be a host name without protocol"]);
  }
  return domain;
}
