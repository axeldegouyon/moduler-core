import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommandFailed, commandOf, run } from "./run.js";
import { TestStore } from "./test-store.js";

let root: string;
const write = (file: string, text: string) => {
  mkdirSync(join(root, file, ".."), { recursive: true });
  writeFileSync(join(root, file), text);
};
beforeEach(() => (root = mkdtempSync(join(tmpdir(), "store-"))));
afterEach(() => rmSync(root, { recursive: true }));

describe("a store for the tests", () => {
  const options = { log: () => undefined, env: {} };

  it("names the theme and the modules that it lacks", async () => {
    write("local/modules/payment-sandbox/package.json", "{}");
    const env = { DATABASE_URL: "postgres://nobody@127.0.0.1:1/shop" };
    const store = new TestStore({ root, ...options, env });
    await expect(store.open()).rejects.toThrow(
      "./moduler add -t linen -m analytics-sandbox -m supplier-sandbox",
    );
    await store.remove();
  });

  it.each([
    ["the database", "DATABASE_URL", "postgres://nobody@", "/shop", "The database server"],
    ["Redis", "REDIS_URL", "redis://", "", "Redis"],
  ])(
    "leaves the build of the developer when %s does not answer",
    async (_name, variable, start, end, message) => {
      write("apps/storefront/.next/BUILD_ID", "1");
      write("local/themes/plain/index.ts", "");
      for (const family of ["payment", "analytics", "supplier"]) {
        write(`local/modules/${family}-sandbox/package.json`, "{}");
      }
      const server = createServer((socket) => socket.destroy()).listen(0, "127.0.0.1");
      await once(server, "listening");
      const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
      write("local/.env", `${variable}=${start}${host}${end}\n`);
      const store = new TestStore({ root, ...options });
      await expect(store.open()).rejects.toThrow(`${message} ${host} refused`);
      await store.remove();
      server.close();
      expect(existsSync(join(root, "apps/storefront/.next/BUILD_ID"))).toBe(true);
    },
  );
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
