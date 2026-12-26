import {
  type AdapterContext,
  type DeliveryResult,
  type EventSink,
  type OutboundEvent,
  settingsOf,
} from "@modulerjs/config";
import { SandboxLog } from "@modulerjs/config/sandbox";
import { analyticsSandbox } from "./index.js";

/** Receives the events of the store on the server, and writes them in `events.jsonl`. */
export class SandboxSink implements EventSink {
  readonly purpose = "ANALYTICS";
  readonly received: OutboundEvent[] = [];
  /** Refuses every event, to see the store try again. */
  isDown = false;
  readonly #log: SandboxLog;

  /** @param context The store config. */
  constructor({ config }: Pick<AdapterContext, "config">) {
    this.#log = new SandboxLog(settingsOf(config, analyticsSandbox).folder, "events");
  }

  /** @inheritdoc */
  async send(event: OutboundEvent): Promise<DeliveryResult> {
    if (this.isDown) return { status: "RETRY" };
    await this.#log.write(event);
    this.received.push(event);
    return { status: "SENT" };
  }
}
