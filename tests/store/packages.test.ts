import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { TestStore, THEMES } from "../support/index.js";

const LINEN = "@moduler/theme-linen";
const SMTP = "@moduler/module-email-smtp";
const PATH = "/admin/packages";
const ARCHIVE = { name: "a.zip", content: Buffer.from("PK\u0003\u0004 sample").toString("base64") };

const folder = mkdtempSync(join(tmpdir(), "moduler-apply-"));
let store: TestStore;
beforeAll(async () => {
  store = await TestStore.open({
    ...{ catalog: null, themes: THEMES, env: { APPLY_FOLDER: folder } },
    answers: { setup: { theme: "linen" } },
  });
});
beforeEach(() => {
  for (const name of ["state", "requests"]) {
    rmSync(join(folder, name), { recursive: true, force: true });
    mkdirSync(join(folder, name));
  }
});
afterAll(async () => {
  await store?.close();
  rmSync(folder, { recursive: true, force: true });
});

const requests = () => readdirSync(join(folder, "requests"));
/** Writes what the server says of its packages. */
function sayState(): void {
  const one = (name: string, at: string, version: string | null, state: string) => ({
    ...{ name, folder: at, description: "", version, latest: "1.0.0", next: null, state },
  });
  const state = {
    ...{ seenAt: new Date().toISOString(), checkedAt: null, isAutomatic: false, job: null },
    packages: [
      one(LINEN, "local/themes/linen", "1.0.0", "installed"),
      one(SMTP, "local/modules/email-smtp", null, "available"),
    ],
  };
  writeFileSync(join(folder, "state/state.json"), JSON.stringify(state));
}

it("asks the server, and notes who did", async () => {
  const owner = await store.operator();
  const ask = (body: object) => owner.post(PATH, body);
  expect((await owner.get(PATH)).data).toMatchObject({ isAvailable: false });
  sayState();
  const { data: view } = await owner.get(PATH);
  expect(view).toMatchObject({ isAvailable: true, job: null });
  // The store shows this theme.
  expect(view.packages[0]).toMatchObject({ name: LINEN, isUsed: true });
  const change = (...tasks: object[]) => ask({ action: "change", tasks });
  expect((await change({ action: "remove", name: LINEN })).status).toBe(400);
  expect((await change({ action: "install", names: [SMTP] })).status).toBe(400);
  expect(requests()).toEqual([]);

  const sent = await owner.post(`${PATH}/archive`, ARCHIVE);
  expect([sent.status, requests()]).toEqual([201, [`${sent.data.id}.zip`]]);
  const tasks = [
    { action: "install", name: SMTP },
    { action: "install", archive: sent.data.id },
  ];
  expect((await change(...tasks)).status).toBe(202);
  const name = requests().find((file) => file.endsWith(".json"))!;
  const request = JSON.parse(readFileSync(join(folder, "requests", name), "utf8"));
  expect(request).toEqual({ id: expect.any(String), action: "change", tasks });
  expect((await owner.get(PATH)).data).toMatchObject({ isWaiting: true });
  expect((await ask({ action: "check" })).status).toBe(409);
  for (const file of requests()) rmSync(join(folder, "requests", file));
  expect((await ask({ action: "automatic", isOn: true })).status).toBe(202);
  const log = JSON.stringify((await owner.get("/admin/logs/changes")).data);
  expect(log).toContain("automatic updates: on");
  expect(log).toContain(`install ${SMTP}`);
  expect(log).toContain("a.zip (sha256 ");
  expect(log).toContain(`install the archive ${sent.data.id}`);
});

it("is for owners who signed in", async () => {
  sayState();
  const manager = await store.operator("MANAGER");
  expect((await manager.get(PATH)).status).toBe(403);
  const body = { action: "change", tasks: [{ action: "install", name: SMTP }] };
  expect((await manager.post(PATH, body)).status).toBe(403);
  expect((await manager.post(`${PATH}/archive`, ARCHIVE)).status).toBe(403);
  expect((await store.shopper.post(PATH, body)).status).toBe(401);
  expect(requests()).toEqual([]);
});
