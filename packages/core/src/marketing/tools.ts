import type { MarketingGateway } from "@moduler/contracts";
import { runEach } from "../platform/run-each.js";

type Tool = Pick<
  MarketingGateway,
  "identify" | "setSubscription" | "listOptOuts" | "listUnengaged" | "erase"
>;

/**
 * The marketing tools of the store, spoken to as one. The store keeps the choice of each person,
 * and tells it to every tool: someone who leaves one of them leaves them all.
 */
export class MarketingTools implements Tool {
  /** @param tools Those that are turned on. */
  constructor(private readonly tools: readonly Tool[]) {}

  /** @inheritdoc */
  identify(profile: Parameters<Tool["identify"]>[0]): Promise<void> {
    return this.#each((tool) => tool.identify(profile));
  }

  /** @inheritdoc */
  setSubscription(email: string, subscribed: boolean): Promise<void> {
    return this.#each((tool) => tool.setSubscription(email, subscribed));
  }

  /** @inheritdoc */
  erase(email: string): Promise<void> {
    return this.#each((tool) => tool.erase(email));
  }

  /** @returns Those that opted out in one tool at least. */
  async listOptOuts(emails: string[]): Promise<string[]> {
    const lists = await Promise.all(this.tools.map((tool) => tool.listOptOuts(emails)));
    return [...new Set(lists.flat())];
  }

  /**
   * @returns Those that every tool finds silent. One that they still read in a tool is enough to
   *   keep them: the choice counts for all the tools.
   */
  async listUnengaged(emails: string[], since: Date): Promise<string[]> {
    const [first, ...others] = await Promise.all(
      this.tools.map((tool) => tool.listUnengaged(emails, since)),
    );
    return (first ?? []).filter((email) => others.every((list) => list.includes(email)));
  }

  /** @param ask What to ask. It is asked to every tool, even when one does not answer. */
  #each(ask: (tool: Tool) => Promise<void>): Promise<void> {
    return runEach(this.tools.map((tool) => () => ask(tool)));
  }
}
