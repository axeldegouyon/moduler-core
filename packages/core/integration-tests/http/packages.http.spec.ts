import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Modules } from "@medusajs/framework/utils";
import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import { adminHeaders, APP, setupStore, TEST_ENV } from "./helpers";

/** Stands for the folders that the store shares with the installer of the server. */
const folder = mkdtempSync(join(tmpdir(), "installer-"));
const PATH = "/admin/moduler/packages";
const LINEN = "@modulerjs/theme-linen";
const SMTP = "@modulerjs/module-email-smtp";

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
  env: { ...TEST_ENV, INSTALLER_FOLDER: folder },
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

    it("asks the installer of the server, and notes who did", async () => {
      const { config } = await adminHeaders(getContainer());
      const ask = (body: object) => api.post(PATH, body, config);
      expect((await api.get(PATH, config)).data).toMatchObject({ isAvailable: false });
      sayState();
      const { data: view } = await api.get(PATH, config);
      expect(view).toMatchObject({ isAvailable: true, job: null });
      // The store shows this theme.
      expect(view.packages[0]).toMatchObject({ name: LINEN, isUsed: true });
      expect((await ask({ action: "remove", names: [LINEN] })).status).toBe(400);
      expect((await ask({ action: "install", names: SMTP })).status).toBe(400);
      expect(requests()).toEqual([]);

      expect((await ask({ action: "install", names: [SMTP] })).status).toBe(202);
      const request = JSON.parse(readFileSync(join(folder, "requests", requests()[0]!), "utf8"));
      expect(request).toEqual({ id: expect.any(String), action: "install", names: [SMTP] });
      expect((await api.get(PATH, config)).data).toMatchObject({ isWaiting: true });
      expect((await ask({ action: "check" })).status).toBe(409);
      rmSync(join(folder, "requests", requests()[0]!));
      const content = Buffer.from("PK\u0003\u0004 sample").toString("base64");
      const sent = await api.post(`${PATH}/archive`, { name: "a.zip", content }, config);
      expect([sent.status, requests()]).toEqual([
        202,
        expect.arrayContaining([expect.stringMatching(/\.zip$/), expect.stringMatching(/\.json$/)]),
      ]);
      for (const file of requests()) rmSync(join(folder, "requests", file));
      expect((await ask({ action: "automatic", isOn: true })).status).toBe(202);
      const log = async () =>
        JSON.stringify((await api.get("/admin/moduler/logs/audit", config)).data);
      // The log is written once the answer is sent.
      while (!(await log()).includes("automatic updates: on")) await sleep(50);
      expect(await log()).toContain(`install ${SMTP}`);
      expect(await log()).toContain("install the archive a.zip (sha256 ");
    });

    it("is for owners who signed in", async () => {
      sayState();
      const manager = (await adminHeaders(getContainer(), true, "MANAGER")).config;
      expect((await api.get(PATH, manager)).status).toBe(403);
      const body = { action: "install", names: [SMTP] };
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
