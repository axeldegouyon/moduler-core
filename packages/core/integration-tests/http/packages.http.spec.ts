import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Modules } from "@medusajs/framework/utils";
import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import { adminHeaders, APP, setupStore, TEST_ENV } from "./helpers";

/** Stands for the folders that the store shares with the server. */
const folder = mkdtempSync(join(tmpdir(), "packages-"));
const PATH = "/admin/moduler/packages";
const LINEN = "@moduler/theme-linen";
const SMTP = "@moduler/module-email-smtp";

function sayState(change: object = {}): void {
  const one = (name: string, at: string, version: string | null, state: string) => ({
    ...{ name, folder: at, description: "", version, latest: "1.0.0", next: null, state },
  });
  const state = {
    ...{ seenAt: new Date().toISOString(), checkedAt: null, isAutomatic: false, job: null },
    packages: [
      one(LINEN, "local/themes/linen", "1.0.0", "installed"),
      one(SMTP, "local/modules/email-smtp", null, "available"),
    ],
    ...change,
  };
  writeFileSync(join(folder, "state/state.json"), JSON.stringify(state));
}

medusaIntegrationTestRunner({
  cwd: APP,
  medusaConfigFile: APP,
  env: { ...TEST_ENV, APPLY_FOLDER: folder },
  testSuite: ({ api, getContainer }) => {
    beforeEach(async () => {
      await setupStore(getContainer());
      for (const name of ["state", "requests"]) {
        rmSync(join(folder, name), { recursive: true, force: true });
        mkdirSync(join(folder, name));
      }
    });
    afterAll(() => rmSync(folder, { recursive: true, force: true }));
    const requests = () => readdirSync(join(folder, "requests"));

    it("asks the server, and notes who did", async () => {
      const { config } = await adminHeaders(getContainer());
      const ask = (body: object) => api.post(PATH, body, config);
      expect((await api.get(PATH, config)).data).toMatchObject({ isAvailable: false });
      sayState();
      const { data: view } = await api.get(PATH, config);
      expect(view).toMatchObject({ isAvailable: true, job: null });
      // The store shows this theme.
      expect(view.packages[0]).toMatchObject({ name: LINEN, isUsed: true });
      const change = (...tasks: object[]) => ask({ action: "change", tasks });
      expect((await change({ action: "remove", name: LINEN })).status).toBe(400);
      expect((await change({ action: "install", names: [SMTP] })).status).toBe(400);
      expect(requests()).toEqual([]);

      const content = Buffer.from("PK\u0003\u0004 sample").toString("base64");
      const sent = await api.post(`${PATH}/archive`, { name: "a.zip", content }, config);
      expect([sent.status, requests()]).toEqual([201, [`${sent.data.id}.zip`]]);
      const tasks = [
        { action: "install", name: SMTP },
        { action: "install", archive: sent.data.id },
      ];
      expect((await change(...tasks)).status).toBe(202);
      const name = requests().find((file) => file.endsWith(".json"))!;
      const request = JSON.parse(readFileSync(join(folder, "requests", name), "utf8"));
      expect(request).toEqual({ id: expect.any(String), action: "change", tasks });
      expect((await api.get(PATH, config)).data).toMatchObject({ isWaiting: true });
      expect((await ask({ action: "check" })).status).toBe(409);
      for (const file of requests()) rmSync(join(folder, "requests", file));
      expect((await ask({ action: "automatic", isOn: true })).status).toBe(202);
      const log = async () =>
        JSON.stringify((await api.get("/admin/moduler/logs/audit", config)).data);
      // The log is written once the answer is sent.
      while (!(await log()).includes("automatic updates: on")) await sleep(50);
      expect(await log()).toContain(`install ${SMTP}`);
      expect(await log()).toContain("a.zip (sha256 ");
      expect(await log()).toContain(`install the archive ${sent.data.id}`);
    });

    it("is for owners who signed in", async () => {
      sayState();
      const manager = (await adminHeaders(getContainer(), true, "MANAGER")).config;
      expect((await api.get(PATH, manager)).status).toBe(403);
      const body = { action: "change", tasks: [{ action: "install", name: SMTP }] };
      expect((await api.post(PATH, body, manager)).status).toBe(403);
      const archive = { name: "a.zip", content: Buffer.from("PK\u0003\u0004").toString("base64") };
      expect((await api.post(`${PATH}/archive`, archive, manager)).status).toBe(403);
      const { token } = await getContainer()
        .resolve(Modules.API_KEY)
        .createApiKeys({ title: "A program", type: "secret", created_by: "test" });
      const program = { auth: { username: token, password: "" }, validateStatus: () => true };
      expect((await api.post(PATH, body, program)).status).toBe(403);
      expect((await api.post(`${PATH}/archive`, archive, program)).status).toBe(403);
      expect(requests()).toEqual([]);
    });
  },
});
