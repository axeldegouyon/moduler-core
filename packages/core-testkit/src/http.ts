/** What a route answered. */
export interface Answer {
  status: number;
  // The tests say themselves what they expect.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  headers: Headers;
}

/** Answers requests without a network. */
export interface Server {
  request(path: string, init?: RequestInit): Response | Promise<Response>;
}

/** Someone who calls the store, always with the same headers. */
export class Client {
  /** @param server The store. @param headers Sent with each request. */
  constructor(
    protected readonly server: Server,
    readonly headers: Readonly<Record<string, string>> = {},
  ) {}

  /** @param path A route. @returns What it answers. */
  get(path: string): Promise<Answer> {
    return this.call("GET", path);
  }

  /** @param path A route. @param body What it receives. @param headers For this request only. @returns What it answers. */
  post(path: string, body: unknown = {}, headers = {}): Promise<Answer> {
    return this.call("POST", path, body, headers);
  }

  /** @param path A route. @returns What it answers. */
  delete(path: string): Promise<Answer> {
    return this.call("DELETE", path);
  }

  /**
   * Call a route.
   *
   * @param method How.
   * @param path Its path.
   * @param body An object, or the exact text to send.
   * @param headers For this request only.
   * @returns What it answers.
   */
  async call(method: string, path: string, body?: unknown, headers = {}): Promise<Answer> {
    const response = await this.server.request(path, {
      method,
      headers: { "content-type": "application/json", ...this.headers, ...headers },
      ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    const isJson = response.headers.get("content-type")?.includes("json");
    const data: unknown = isJson ? await response.json() : await response.text();
    return { status: response.status, data, headers: response.headers };
  }
}

/** @param answer An answer. @returns The cookies that it sets, as a browser sends them back. */
export function cookiesOf({ headers }: { headers: Headers }): string {
  return headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}
