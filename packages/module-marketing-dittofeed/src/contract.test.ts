import type { StoreConfig } from "@modulerjs/config";
import { marketingContract } from "@modulerjs/marketing-testkit";
import { describe, it } from "vitest";
import { DittofeedClient, DittofeedMarketing } from "./server.js";

const GROUP = "5f0c1d3e-1111-4222-8333-444455556666";
const config = {
  identity: { id: "sample", name: "Sample", domain: "example.com", supportEmail: "a@example.com" },
  locales: ["en"],
  defaultLocale: "en",
  email: {},
  integrations: [{ family: "marketing", name: "dittofeed", settings: { marketingGroupId: GROUP } }],
} as unknown as StoreConfig;

interface Body {
  userId: string;
  userIds: string[];
  messageId: string;
  name: string;
  userUpdates: { userId: string; changes: Record<string, boolean> }[];
}

/** A Dittofeed that remembers its profiles, its groups and its journeys. */
class FakeDittofeed {
  readonly events: string[] = [];
  isDown = false;
  readonly #groupsOf = new Map<string, Record<string, boolean>>();
  readonly #resources = new Map<string, object[]>();

  http: typeof fetch = async (input, init) => {
    if (this.isDown) return new Response(null, { status: 503 });
    const { pathname } = new URL(String(input));
    const path = pathname.replace(/^\/api\/(admin|public\/apps)\//, "").replace(/\/$/, "");
    const body = JSON.parse(String(init?.body ?? "{}")) as Body;
    switch (`${init?.method} ${path}`) {
      case "POST identify":
        this.#groupsOf.set(body.userId, this.#groupsOf.get(body.userId) ?? {});
        return new Response(null, { status: 204 });
      case "POST track":
        this.events.push(body.messageId);
        return new Response(null, { status: 204 });
      case "PUT subscription-groups/assignments":
        for (const { userId, changes } of body.userUpdates) {
          this.#groupsOf.set(userId, { ...this.#groupsOf.get(userId), ...changes });
        }
        return Response.json({});
      case "POST users":
        return Response.json({ users: body.userIds.flatMap((id) => this.#profile(id)) });
      case "DELETE users":
        for (const id of body.userIds) this.#groupsOf.delete(id);
        return new Response(null, { status: 204 });
      case "GET deliveries":
        return Response.json({ items: [] });
    }
    const known = this.#resources.get(path) ?? [];
    if (init?.method === "GET") return Response.json({ [path]: known });
    const saved = { id: `${path}-${known.length}`, ...body };
    this.#resources.set(path, [...known, saved]);
    return Response.json(saved);
  };

  #profile(id: string): object[] {
    const groups = this.#groupsOf.get(id);
    if (!groups) return [];
    const subscriptions = Object.entries(groups).map(([group, subscribed]) => ({
      id: group,
      subscribed,
    }));
    return [{ id, subscriptions }];
  }
}

describe("DittofeedMarketing", () => {
  const contract = marketingContract(() => {
    const dittofeed = new FakeDittofeed();
    const options = {
      url: "http://dittofeed:3000",
      workspaceId: "ws",
      writeKey: "Basic key",
      adminKey: "admin",
      signingSecret: "secret",
    };
    const client = new DittofeedClient(options, dittofeed.http);
    return {
      gateway: new DittofeedMarketing({ config, env: {} }, client),
      receivedEvents: () => dittofeed.events,
      refuse: () => {
        dittofeed.isDown = true;
      },
    };
  });
  for (const { name, run } of contract) it(name, run);
});
