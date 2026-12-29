const API = "https://api.stripe.com";
/** Fixed, so that an upgrade of the account does not change what the answers look like. */
const VERSION = "2026-12-16.endive";
const TIMEOUT_MS = 20_000;

/** The parameters of a request. */
export type Form = { [key: string]: string | number | boolean | Form | null | undefined };

/** What a payment is for Stripe. */
export interface PaymentIntent {
  id: string;
  status:
    | "requires_payment_method"
    | "requires_confirmation"
    | "requires_action"
    | "processing"
    | "requires_capture"
    | "canceled"
    | "succeeded";
  amount: number;
  currency: string;
  client_secret?: string | null;
  payment_method?: string | { id: string } | null;
  last_payment_error?: {
    code?: string;
    decline_code?: string;
    payment_method?: { id: string } | null;
  } | null;
  metadata?: Record<string, string>;
}

/** Raised when Stripe does not do what it is asked. It never carries the request. */
export class StripeError extends Error {
  readonly status: number;
  /** Stripe's code for the problem; for a card, the one of the bank. */
  readonly reason: string;
  /** The payment that a bank refused. */
  readonly intent: PaymentIntent | null;

  /** @param status The HTTP status. @param reason Why. @param intent The payment, if it exists. */
  constructor(status: number, reason: string, intent: PaymentIntent | null = null) {
    super(`Stripe answered ${status}: ${reason}`);
    this.name = "StripeError";
    this.status = status;
    this.reason = reason;
    this.intent = intent;
  }

  /** Whether the same request may work later. */
  get retryable(): boolean {
    return (
      this.status === 409 ||
      this.status === 429 ||
      this.status >= 500 ||
      // A wrong key is corrected in the admin; the balance grows with the next sales.
      this.status === 401 ||
      this.status === 403 ||
      this.reason === "balance_insufficient"
    );
  }
}

/** HTTP client of Stripe's API. */
export class StripeClient {
  readonly #apiKey: string;
  readonly #http: typeof fetch;

  /** @param apiKey The secret key of the store. @param http The HTTP client. */
  constructor(apiKey: string, http: typeof fetch = (input, init) => fetch(input, init)) {
    this.#apiKey = apiKey;
    this.#http = http;
  }

  /** @param path The path. @param query Its parameters. @returns The answer. @throws {StripeError} */
  get<T>(path: string, query: Form = {}): Promise<T> {
    const text = encodeForm(query).toString();
    return this.#call("GET", text ? `${path}?${text}` : path);
  }

  /**
   * Change something.
   *
   * @param path The path.
   * @param body The parameters.
   * @param idempotencyKey Makes a repeated request return the first result, for a day.
   * @returns The answer.
   * @throws {StripeError} If Stripe refuses; other errors come from the network.
   */
  post<T>(path: string, body: Form = {}, idempotencyKey?: string): Promise<T> {
    return this.#call("POST", path, body, idempotencyKey);
  }

  /** @param method The method. @param path The path. @param body The parameters. @param key Of the request. @returns The answer. */
  async #call<T>(method: "GET" | "POST", path: string, body?: Form, key?: string): Promise<T> {
    const response = await this.#http(`${API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.#apiKey}`,
        "stripe-version": VERSION,
        ...(body && { "content-type": "application/x-www-form-urlencoded" }),
        ...(key && { "idempotency-key": key }),
      },
      ...(body && { body: encodeForm(body).toString() }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return (await response.json()) as T;
    const { error } = (await response.json().catch(() => ({}))) as {
      error?: {
        type?: string;
        code?: string;
        decline_code?: string;
        payment_intent?: PaymentIntent;
      };
    };
    const reason = error?.decline_code ?? error?.code ?? error?.type ?? "unknown";
    throw new StripeError(response.status, reason, error?.payment_intent ?? null);
  }
}

/** @param form Nested parameters. @param prefix The parent's key. @returns Stripe's form encoding. */
function encodeForm(form: Form, prefix = ""): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(form)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === "object") {
      encodeForm(value, name).forEach((nested, nestedName) => params.append(nestedName, nested));
    } else params.append(name, String(value));
  }
  return params;
}
