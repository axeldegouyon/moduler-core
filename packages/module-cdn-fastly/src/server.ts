import {
  type CdnContext,
  CdnError,
  type ContentDeliveryNetwork,
  EVERY_PAGE,
  labelsToForget,
  type OutdatedPages,
  settingsOf,
} from "@modulerjs/config";
import { fastly } from "./index.js";

const API = "https://api.fastly.com/service";
const TIMEOUT_MS = 10_000;
/** What Fastly accepts in one request. */
const MAX_PER_REQUEST = 256;

/** Empties the cache of a Fastly service, by the labels that the store gives to its pages. */
export class FastlyCdn implements ContentDeliveryNetwork {
  readonly #address: string;
  readonly #token: string;

  /** @param context The store config and its secrets. @param http The HTTP client. */
  constructor(
    { config, env }: CdnContext,
    private readonly http: typeof fetch = (input, init) => fetch(input, init),
  ) {
    this.#address = `${API}/${settingsOf(config, fastly).serviceId}/purge`;
    this.#token = env.FASTLY_API_TOKEN!;
  }

  /** @inheritdoc */
  async purge(pages: OutdatedPages | "all"): Promise<void> {
    const labels = labelsToForget(pages);
    if (labels.length === 0) return;
    const sent = labels.length > MAX_PER_REQUEST ? [EVERY_PAGE] : labels;
    let response: Response;
    try {
      response = await this.http(this.#address, {
        method: "POST",
        headers: { "fastly-key": this.#token, "content-type": "application/json" },
        body: JSON.stringify({ surrogate_keys: sent }),
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new CdnError("no answer", true);
    }
    const { ok, status } = response;
    if (!ok) throw new CdnError(`status ${status}`, status === 429 || status >= 500);
  }
}
