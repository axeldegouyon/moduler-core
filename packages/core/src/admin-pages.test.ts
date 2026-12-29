import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { adminPages } from "./admin-pages.js";
import { newApp } from "./http.js";

let folder = "";
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "admin-"));
  await mkdir(join(folder, "assets"));
  await writeFile(join(folder, "index.html"), "<title>Admin</title>");
  await writeFile(join(folder, "assets/main-1a2b.js"), "run()");
});
afterEach(() => rm(folder, { recursive: true }));

it("gives the same page to every address of the admin, never kept and never in a frame", async () => {
  const app = newApp();
  adminPages(app, "https://pictures.example.com/static", folder);
  for (const path of ["/app", "/app/", "/app/orders/order_1", "/app/index.html"]) {
    const answer = await app.request(path);
    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe("<title>Admin</title>");
    expect(answer.headers.get("cache-control")).toBe("no-cache");
    const policy = answer.headers.get("content-security-policy");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("https://pictures.example.com;");
  }
  expect((await app.request("/")).headers.get("location")).toBe("/app");
});

it("lets the browser keep the scripts, whose name changes with them", async () => {
  const app = newApp();
  adminPages(app, "https://shop.example.com/static", folder);
  const script = await app.request("/app/assets/main-1a2b.js");
  expect(await script.text()).toBe("run()");
  expect(script.headers.get("content-type")).toContain("text/javascript");
  expect(script.headers.get("cache-control")).toContain("immutable");
  // One of the version before must not answer with a page, which the browser would run.
  expect((await app.request("/app/assets/main-0000.js")).status).toBe(404);
  expect((await app.request("/app/assets/..%2findex.html")).status).toBe(404);
});

it("has no admin before it is built", async () => {
  const app = newApp();
  adminPages(app, "https://shop.example.com/static", join(folder, "none"));
  expect((await app.request("/app")).status).toBe(404);
});
