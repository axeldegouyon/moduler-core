import { createHmac } from "node:crypto";
import type { OutboundEvent } from "@moduler/contracts";
import { describe, expect, it, vi } from "vitest";
import { encrypt } from "../platform/crypto.js";
import { SIGNATURE_HEADER, signedPost } from "../webhooks/index.js";
import { Sinks } from "./sinks.js";

const KEY = "a key";
const EVENT: OutboundEvent = {
  eventId: "7f3c1a52-6f0b-4f43-9f57-1a2b3c4d5e6f",
  name: "order.placed",
  schemaVersion: 1,
  occurredAt: new Date("2026-01-05T10:00:00Z"),
  subjectId: "subject-1",
  customerId: null,
  properties: { order_id: "order_1", value: 50, currency: "eur", items: [{ product_id: "p1" }] },
};
const email = "Shopper@Example.com";
const known = { resolve: async () => ({ email, phone: "+33 6 12 34 56 78" }) };
const endpointFor = (purpose: "OPERATIONS" | "MARKETING") => ({
  ...{ url: "https://hooks.example.com", purpose, secret_encrypted: encrypt("s", KEY) },
});

describe("the receivers of the events", () => {
  const send = async () => ({ status: "SENT" as const });
  const sinksWith = (allows: boolean, post = vi.fn(async () => 200)) =>
    new Sinks({
      sinks: {
        meta: { purpose: "MARKETING", events: ["order.placed"], send },
        marketing: { purpose: null, send },
      },
      ...{ consents: { allows: async () => allows }, contacts: known, post: signedPost(KEY, post) },
    });

  it("get only the events they name", () => {
    const sinks = sinksWith(true);
    expect(sinks.namesFor("order.placed").sort()).toEqual(["marketing", "meta"]);
    expect(sinks.namesFor("order.delivered")).toEqual(["marketing"]);
  });

  it("get nothing that needs a consent without it", async () => {
    const post = vi.fn(async () => 200);
    const sinks = sinksWith(false, post);
    expect(await sinks.send("meta", null, EVENT)).toEqual({ status: "SKIPPED_NO_CONSENT" });
    expect(await sinks.send("marketing", null, EVENT)).toEqual({ status: "SENT" });
    const marketing = await sinks.send("webhook", endpointFor("MARKETING"), EVENT);
    expect(marketing).toEqual({ status: "SKIPPED_NO_CONSENT" });
    expect(post).not.toHaveBeenCalled();
    expect(await sinksWith(true).send("meta", null, EVENT)).toEqual({ status: "SENT" });
    for (const gone of ["unknown", "constructor"]) {
      expect(await sinks.send(gone, null, EVENT)).toBeNull();
    }
  });

  it("know the email for a marketing webhook only, and for an event that needs it", async () => {
    const captured = { ...EVENT, name: "contact.captured" as const };
    const bodyFor = async (purpose: "OPERATIONS" | "MARKETING", event: OutboundEvent) => {
      const post = vi.fn(async (_url: string, _body: string) => 200);
      await sinksWith(true, post as never).send("webhook", endpointFor(purpose), event);
      return post.mock.calls[0]![1];
    };
    expect(await bodyFor("MARKETING", captured)).toContain(email);
    expect(await bodyFor("OPERATIONS", captured)).not.toContain(email);
    expect(await bodyFor("MARKETING", EVENT)).not.toContain(email);
  });
});

describe("a webhook", () => {
  it("is signed, with its time and its exact body", async () => {
    const post = vi.fn(async (..._call: [string, string, Record<string, string>, number]) => 200);
    await signedPost(KEY, post)(endpointFor("OPERATIONS"), { type: "order.placed" });
    const [, body, headers] = post.mock.calls[0]!;
    const [, timestamp, signature] = /^t=(\d+),v1=(\w+)$/.exec(headers[SIGNATURE_HEADER]!)!;
    const expected = createHmac("sha256", "s").update(`${timestamp}.${body}`).digest("hex");
    expect(signature).toBe(expected);
    expect(JSON.parse(body)).toEqual({ type: "order.placed" });
  });

  it("is tried again after a refusal, a timeout and a private address", async () => {
    const send = (post: () => Promise<number>) =>
      signedPost(KEY, post)(endpointFor("OPERATIONS"), {});
    expect(await send(async () => 410)).toEqual({ status: "RETRY", responseCode: 410 });
    const timeout = () => Promise.reject(new Error("timeout"));
    expect(await send(timeout)).toEqual({ status: "RETRY" });
    const local = { ...endpointFor("OPERATIONS"), url: "https://127.0.0.1/hook" };
    expect(await signedPost(KEY)(local, {})).toEqual({ status: "RETRY", responseCode: 0 });
  });
});
