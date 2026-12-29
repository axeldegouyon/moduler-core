const TIMEOUT_MS = 15_000;
const NO_ANSWER = "The store does not answer";
/** Says that a request comes from the pages themselves, which all share one address. */
const STOREFRONT_HEADER = "x-moduler-storefront";
/** How long a page may be out of date when the backend cannot say that something changed. */
const MAX_AGE_S = 300;
/** How many answers are remembered: those that every page needs, and the most visited products. */
const MAX_ANSWERS = 200;

/** An answer the backend refused. */
export class BackendError extends Error {
  /**
   * @param status The HTTP status; 503 when the backend did not answer.
   * @param message Its message, which never holds internal details.
   */
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "BackendError";
  }
}

export interface BackendRequest {
  method?: "GET" | "POST" | "DELETE";
  body?: Record<string, unknown>;
  /** A list is sent as one text, with commas. */
  query?: Record<string, string | number | readonly string[] | undefined>;
  /** The session of a customer or an affiliate. */
  token?: string;
  /** Whether the storefront itself asks, and not one of its visitors. */
  isOwn?: boolean;
  /** The visitor's address, so that limits count visitors and not the storefront. */
  ip?: string;
  /**
   * Keep the answer in Next's cache until one of these tags expires, and the last one in memory,
   * so that the pages still open while the backend restarts.
   */
  cacheTags?: readonly string[];
}

export interface BackendOptions {
  /** Where the backend is reached from the storefront's server. */
  url: string;
  /** The secret shared with the backend, whose limits per visitor do not apply to the pages. */
  secret?: string;
}

/** The only way the storefront reaches the backend, always from the server. */
export class Backend {
  readonly #options: BackendOptions;
  /** The last answers with a tag, from the least to the most recently used. */
  readonly #answers = new Map<string, unknown>();

  /** @param options Where the backend is, and the secret that both share. */
  constructor(options: BackendOptions) {
    this.#options = options;
  }

  /**
   * Call a store route.
   *
   * @param path The route.
   * @param request What to send.
   * @returns The JSON answer; null when it is empty. With a tag, the last one that is known when
   *   the backend does not answer.
   * @throws {BackendError} If the backend refuses, or does not answer and nothing is known.
   */
  async call<T>(path: string, request: BackendRequest = {}): Promise<T> {
    if (!request.cacheTags) return this.send<T>(path, request);
    const key = JSON.stringify([path, request.query]);
    try {
      return this.remember(key, await this.send<T>(path, request));
    } catch (error) {
      const isDown = error instanceof BackendError && error.status === 503;
      if (!isDown || !this.#answers.has(key)) throw error;
      return this.remember(key, this.#answers.get(key) as T);
    }
  }

  /** Keep an answer as the most recent one, and drop the oldest above the limit. */
  private remember<T>(key: string, answer: T): T {
    this.#answers.delete(key);
    this.#answers.set(key, answer);
    if (this.#answers.size > MAX_ANSWERS) {
      this.#answers.delete(this.#answers.keys().next().value!);
    }
    return answer;
  }

  /** Send one request. @throws {BackendError} If the backend refuses or does not answer. */
  private async send<T>(path: string, request: BackendRequest): Promise<T> {
    const { method = "GET", body, query, token, ip, cacheTags } = request;
    const { isOwn = Boolean(cacheTags) } = request;
    const { url, secret } = this.#options;
    let response: Response;
    let answer: { message?: string } | null;
    try {
      response = await fetch(`${url}${path}${toSearch(query)}`, {
        method,
        ...(body && { body: JSON.stringify(body) }),
        headers: {
          ...(body && { "content-type": "application/json" }),
          ...(token && { authorization: `Bearer ${token}` }),
          ...(ip && { "x-forwarded-for": ip }),
          // A visitor's own request must stay under the limits.
          ...(isOwn && secret && { [STOREFRONT_HEADER]: secret }),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(cacheTags
          ? { next: { tags: [...cacheTags], revalidate: MAX_AGE_S } }
          : { cache: "no-store" as const }),
      });
      const isJson = response.headers.get("content-type")?.includes("json");
      answer = isJson ? await response.json() : null;
    } catch {
      throw new BackendError(503, NO_ANSWER);
    }
    if (response.ok) return answer as T;
    if (response.status >= 500) throw new BackendError(503, NO_ANSWER);
    throw new BackendError(response.status, answer?.message ?? "Refused");
  }
}

/** @param query The parameters. @returns The end of the address, with its question mark. */
function toSearch(query: BackendRequest["query"] = {}): string {
  const search = new URLSearchParams(
    Object.entries(query).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, String(value)]],
    ),
  );
  return search.size > 0 ? `?${search}` : "";
}
