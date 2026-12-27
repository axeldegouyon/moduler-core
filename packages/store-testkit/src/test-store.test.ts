import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineIntegration, z } from "@modulerjs/config";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommandFailed, commandOf, run } from "./run.js";
import { missingVariables } from "./store-files.js";
import { TestStore } from "./test-store.js";

let root: string;
const write = (file: string, text: string) => {
  mkdirSync(join(root, file, ".."), { recursive: true });
  writeFileSync(join(root, file), text);
};
beforeEach(() => (root = mkdtempSync(join(tmpdir(), "store-"))));
afterEach(() => rmSync(root, { recursive: true }));

describe("the files of a store", () => {
  it("offer every variable of its services", () => {
    const post = defineIntegration({
      family: "email",
      name: "post",
      settings: z.strictObject({ box: z.string() }),
    });
    write(".env.example", "# STORE_DOMAIN=\nSTORE_EMAIL_POST_BOX=\n");
    write("infra/settings.yaml", "services:\n  settings:\n    environment:\n      STORE_DOMAIN:\n");
    const missing = missingVariables(root, [post]);
    expect(missing).toContain("infra/settings.yaml does not have STORE_EMAIL_POST_BOX");
    expect(missing).not.toContain(".env.example does not have STORE_EMAIL_POST_BOX");
    expect(missing.join()).not.toContain("STORE_DOMAIN");
  });
});

describe("a store for the tests", () => {
  const options = { log: () => undefined, env: {} };

  it("asks for a database server", () => {
    expect(() => new TestStore({ root, ...options })).toThrow("Set DATABASE_URL");
  });

  it("names the variables that the files of the store forgot, before it touches anything", async () => {
    write(".env.example", "");
    write("infra/settings.yaml", "");
    write("store/integrations.ts", "export const integrations = [];");
    write("apps/storefront/.next/BUILD_ID", "1");
    const env = { DATABASE_URL: "postgres://nobody@localhost:1/shop" };
    const store = new TestStore({ root, ...options, env });
    await expect(store.open()).rejects.toThrow("does not have STORE_DOMAIN");
    await store.remove();
    expect(existsSync(join(root, "apps/storefront/.next/BUILD_ID"))).toBe(true);
  });
});

describe("a command", () => {
  it("fails with the end of what it wrote", async () => {
    await run(["-e", "process.exit(0)"], {});
    const failing = run(["-e", "console.log('the reason'); process.exit(3)"], {});
    await expect(failing).rejects.toThrow(CommandFailed);
    await expect(run(["-e", "throw new Error('why')"], {})).rejects.toThrow("why");
  });

  it("is looked for in the packages of the store", () => {
    expect(() => commandOf(root, "medusa")).toThrow("medusa is not installed");
  });
});
