import { afterAll, beforeAll, expect, it } from "vitest";
import { TestStore } from "../support/index.js";

/** What nobody sends by accident: an id is one of them, a page never asks the others. */
const IDS = ["x_unknown", "%00", "%F0%9F%98%80", "a".repeat(300)];
const SEARCHES = [
  "",
  "q=%00",
  "q=%25%5C_'",
  "limit=-1",
  "limit=1e9",
  "offset=99999999999999999999",
  "locale=xx-YY",
  "from=nope&to=2020-99-99",
];
const BODIES = [
  undefined,
  "not json",
  "[]",
  "{}",
  '{"id":"x","ids":["x"]}',
  '{"email":"a@example.com","password":"\\u0000","q":"\\u0000"}',
];

let store: TestStore;
beforeAll(async () => {
  store = await TestStore.open();
});
afterAll(() => store?.close());

it("answers a request that makes no sense with a refusal, never with an error", async () => {
  const owner = await store.operator();
  const { app } = store.core;
  const isRoute = ({ method, path }: { method: string; path: string }) =>
    method !== "ALL" && !path.includes("*");
  const routes = new Set(app.routes.filter(isRoute).map(({ method, path }) => `${method} ${path}`));
  expect(routes.size).toBeGreaterThan(150);
  const headers = {
    ...owner.headers,
    ...{ "content-type": "application/json", "sec-fetch-site": "same-origin" },
  };
  const failed: string[] = [];
  for (const route of routes) {
    const [method, pattern] = route.split(" ") as [string, string];
    const paths = IDS.map((id) => pattern.replace(/:\w+(\{[^}]*\})?/g, id));
    const tries =
      method === "GET"
        ? paths.flatMap((path) => SEARCHES.map((search) => ({ path: `${path}?${search}` })))
        : paths.flatMap((path) => BODIES.map((body) => ({ path, body })));
    const statuses = await Promise.all(
      tries.map(
        async ({ path, ...body }) => (await app.request(path, { method, headers, ...body })).status,
      ),
    );
    if (statuses.some((status) => status >= 500)) failed.push(route);
  }
  expect(failed).toEqual([]);
}, 120_000);
