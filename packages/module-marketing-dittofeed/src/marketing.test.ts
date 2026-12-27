import { sampleContext } from "@modulerjs/config/testing";
import { describe, expect, it, vi } from "vitest";
import dittofeed from "./index.ts";
import { DittofeedClient, DittofeedMarketing } from "./server.ts";

const GROUP = "5f0c1d3e-1111-4222-8333-444455556666";
const settings = {
  url: "http://dittofeed:3000",
  workspaceId: "ws",
  marketingGroupId: GROUP,
};
const context = sampleContext(dittofeed, {
  settings,
  secrets: { writeKey: "Basic key", adminKey: "admin" },
});
const marketing = (http: typeof fetch) => {
  const options = { url: settings.url, workspaceId: "ws", signingSecret: "secret" };
  const keys = { writeKey: "Basic key", adminKey: "admin" };
  return new DittofeedMarketing(context, new DittofeedClient({ ...options, ...keys }, http));
};
const event = {
  eventId: "7f3c1a52-6f0b-4f43-9f57-1a2b3c4d5e6f",
  name: "order.placed" as const,
  schemaVersion: 1,
  occurredAt: new Date("2026-01-05T10:00:00Z"),
  subjectId: "subject-1",
  customerId: null,
  properties: { order_id: "order_1" },
};

describe("DittofeedMarketing", () => {
  it("uses the event id as the message id, and an id that hides the email", async () => {
    const http = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    await marketing(http).track("Shopper@Example.com", event);
    const [url, init] = http.mock.calls[0]!;
    expect(String(url)).toBe("http://dittofeed:3000/api/public/apps/track");
    expect(init!.headers).toMatchObject({ authorization: "Basic key" });
    expect(JSON.parse(String(init!.body))).toMatchObject({
      messageId: event.eventId,
      event: "order.placed",
      properties: { order_id: "order_1" },
    });
    expect(String(init!.body).toLowerCase()).not.toContain("example.com");
  });

  it("gives the status of a refusal, so that the event is tried again", async () => {
    const http = async () => new Response(null, { status: 503 });
    await expect(marketing(http).track("a@example.com", event)).rejects.toMatchObject({
      status: 503,
    });
  });

  it("reads opt-outs of the marketing group only", async () => {
    const subscriptions = [
      [{ id: GROUP, subscribed: false }],
      [{ id: GROUP, subscribed: true }],
      [{ id: "other", subscribed: false }],
    ];
    const http = vi.fn<typeof fetch>(async (_url, init) => {
      const { userIds } = JSON.parse(String(init!.body)) as { userIds: string[] };
      return Response.json({
        users: userIds.map((id, i) => ({ id, subscriptions: subscriptions[i] })),
      });
    });
    const emails = ["a@example.com", "b@example.com", "c@example.com"];
    expect(await marketing(http).listOptOuts(emails)).toEqual(["a@example.com"]);
    expect(http.mock.calls[0]![1]!.headers).toMatchObject({ authorization: "Bearer admin" });
  });
});
