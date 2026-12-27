import { createHmac } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import { adminHeaders, APP, setupStore, TEST_ENV } from "./helpers";

/** Stands for the folders that the store shares with the installer of the server. */
const folder = mkdtempSync(join(tmpdir(), "installer-"));
const PATH = "/admin/moduler/packages";
const LINEN = "@modulerjs/theme-linen";
const SMTP = "@modulerjs/module-email-smtp";

/** @returns What an authenticator application shows for this secret, some codes from now. */
function codeOf(secret: string, later = 0): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret.replace(/=+$/, "")]
    .map((letter) => letters.indexOf(letter).toString(2).padStart(5, "0"))
    .join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + later));
  const hash = createHmac("sha1", key).update(step).digest();
  const number = hash.readUInt32BE(hash.at(-1)! & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, "0");
}

function sayState(change: object = {}): void {
  const one = (name: string, version: string | null, latest: string, state: string) => ({
    ...{ name, folder: name, description: "", version, latest, state },
  });
  const state = {
    seenAt: new Date().toISOString(),
    job: null,
    packages: [one(LINEN, "1.0.0", "1.0.0", "installed"), one(SMTP, null, "1.0.0", "available")],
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

    it("asks the installer of the server, once the owner gave their code again", async () => {
      const { config } = await adminHeaders(getContainer());
      const { mfa_factor, secret } = (
        await api.post("/auth/mfa/factors", { provider: "totp" }, config)
      ).data;
      const verify = `/auth/mfa/factors/${mfa_factor.id}/verify`;
      expect((await api.post(verify, { code: codeOf(secret) }, config)).status).toBe(200);
      const ask = (body: object) =>
        api.post(PATH, { action: "install", name: SMTP, ...body }, config);

      expect((await api.get(PATH, config)).data).toMatchObject({ isAvailable: false });
      sayState();
      expect((await api.get(PATH, config)).data).toMatchObject({ isAvailable: true, job: null });
      expect((await ask({ code: "000000" })).status).toBe(400);
      expect((await ask({})).status).toBe(400);
      expect(requests()).toEqual([]);

      // A code works once, and this one was used above.
      expect((await ask({ code: codeOf(secret) })).status).toBe(400);
      expect((await ask({ code: codeOf(secret, 1) })).status).toBe(202);
      expect(requests()).toHaveLength(1);
      const request = JSON.parse(readFileSync(join(folder, "requests", requests()[0]!), "utf8"));
      expect(request).toEqual({ id: expect.any(String), action: "install", name: SMTP });
      expect((await api.get(PATH, config)).data).toMatchObject({ isWaiting: true });
      const { data } = await api.get("/admin/moduler/logs/audit", config);
      expect(JSON.stringify(data)).toContain(`install ${SMTP}`);
    });

    it("is for owners who signed in", async () => {
      sayState();
      const manager = (await adminHeaders(getContainer(), true, "MANAGER")).config;
      expect((await api.get(PATH, manager)).status).toBe(403);
      const body = { action: "install", name: SMTP, code: "123456" };
      expect((await api.post(PATH, body, manager)).status).toBe(403);
      // An owner without a factor has no code to give.
      const { config } = await adminHeaders(getContainer());
      expect((await api.post(PATH, body, config)).status).toBe(400);
      expect(requests()).toEqual([]);
    });
  },
});
