import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommandError } from "./env-file.js";
import { isPackageName, Packages } from "./packages.js";
import type { Runner, RunOptions } from "./runner.js";

const NAME = "@modulerjs/module-email-post";
let root: string;
/** What the registry has. */
let published: { version: string; name?: string; code: string };
/** Whether npm refuses the packages together. */
let hasConflict: boolean;
/** What a search in the registry gives. */
const found = [
  { name: NAME, version: "1.1.0", description: "Emails by post." },
  { name: "@modulerjs/theme-linen", version: "1.0.0" },
  { name: "@modulerjs/core", version: "1.0.0" },
  { name: "@modulerjs/theme-testkit", version: "1.0.0" },
  { name: "module-email-other", version: "1.0.0" },
];
const messages: string[] = [];

const write = (path: string, text: string) => {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
};
const read = (path: string) => readFileSync(join(root, path), "utf8");
const manifest = () => JSON.parse(read("modules/email-post/package.json")) as object;

/** Stands for npm, and runs the real tar. */
const runner: Runner = {
  async run(command: readonly string[], _options?: RunOptions) {
    const [program, action] = command;
    if (program === "tar") execFileSync("tar", command.slice(1));
    if (program === "npm" && action === "install" && hasConflict) {
      throw new CommandError("ERESOLVE");
    }
    if (program === "npm" && action === "pack") {
      const { version, name = NAME, code } = published;
      const about = { name, version, scripts: { test: "x" }, devDependencies: { vitest: "1" } };
      const folder = mkdtempSync(join(tmpdir(), "published-"));
      mkdirSync(join(folder, "package/src"), { recursive: true });
      writeFileSync(join(folder, "package/package.json"), JSON.stringify(about));
      writeFileSync(join(folder, "package/src/index.ts"), code);
      execFileSync("tar", ["-czf", join(command.at(-1)!, "a.tgz"), "-C", folder, "package"]);
      rmSync(folder, { recursive: true });
    }
    if (program === "npm" && action === "search") return JSON.stringify(found);
    if (program === "npm" && action === "view") {
      return JSON.stringify({ version: published.version, time: {} });
    }
    return "";
  },
};
const packages = () => new Packages(root, runner, (line) => messages.push(line));
const states = () =>
  packages()
    .list()
    .map(({ folder, version, state }) => [folder, version, state]);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "store-"));
  published = { version: "1.0.0", code: "export default 1;\n" };
  hasConflict = false;
  messages.length = 0;
});
afterEach(() => rmSync(root, { recursive: true }));

describe("the themes and the modules of a store", () => {
  it("tells their names from the id of a commit", () => {
    expect(["theme-linen", "module-email-smtp", NAME].map(isPackageName)).not.toContain(false);
    expect(["a".repeat(40), "linen", "module-../x", ""].map(isPackageName)).not.toContain(true);
  });

  it("installs one in its folder, without what only its authors need", async () => {
    await packages().add("module-email-post");
    expect(read("modules/email-post/src/index.ts")).toBe("export default 1;\n");
    expect(manifest()).toEqual({ name: NAME, version: "1.0.0" });
    expect(states()).toEqual([["modules/email-post", "1.0.0", "installed"]]);
    await expect(packages().add("module-email-post")).rejects.toThrow("moduler update");
  });

  it("updates one, or says that it is the last version", async () => {
    await packages().add("module-email-post");
    await packages().update("module-email-post");
    expect(messages.at(-1)).toBe(`${NAME} 1.0.0 is the last version`);
    published = { version: "1.1.0", code: "export default 2;\n" };
    await packages().update("module-email-post");
    expect(read("modules/email-post/src/index.ts")).toBe("export default 2;\n");
    expect(states()).toEqual([["modules/email-post", "1.1.0", "installed"]]);
    await expect(packages().update("theme-linen")).rejects.toThrow("moduler add theme-linen");
  });

  it("never erases the changes of the store", async () => {
    await packages().add("module-email-post");
    write("modules/email-post/src/index.ts", "export default 1;\r\n");
    expect(states()[0]![2]).toBe("installed");
    write("modules/email-post/src/index.ts", "export default 'mine';\n");
    expect(states()[0]![2]).toBe("changed");
    published = { version: "1.1.0", code: "export default 2;\n" };
    await expect(packages().update("module-email-post")).rejects.toThrow("another name");
    expect(read("modules/email-post/src/index.ts")).toContain("mine");
  });

  it("puts the former version back when the new one does not go with the store", async () => {
    await packages().add("module-email-post");
    published = { version: "2.0.0", code: "export default 2;\n" };
    hasConflict = true;
    await expect(packages().update("module-email-post")).rejects.toThrow("nothing was changed");
    expect(states()).toEqual([["modules/email-post", "1.0.0", "installed"]]);
    await expect(packages().add("theme-post")).rejects.toThrow("has another name");
  });

  it("lists the official ones, with their last version", async () => {
    await packages().add("module-email-post");
    write("themes/mine/package.json", JSON.stringify({ name: "mine", version: "0.1.0" }));
    const list = await packages().catalog();
    expect(
      list.map(({ folder, version, latest, state }) => [folder, version, latest, state]),
    ).toEqual([
      ["modules/email-post", "1.0.0", "1.1.0", "installed"],
      ["themes/linen", null, "1.0.0", "available"],
      ["themes/mine", "0.1.0", null, "own"],
    ]);
  });

  it("refuses a package that npm did not sign, when the signature counts", async () => {
    const strict = new Packages(
      root,
      runner,
      () => undefined,
      async () => [],
    );
    await expect(strict.add("module-email-post")).rejects.toThrow("not signed by npm");
    expect(states()).toEqual([]);
  });

  it("lists the folders of the store itself, and what is missing", async () => {
    await packages().add("module-email-post");
    rmSync(join(root, "modules/email-post"), { recursive: true });
    write("themes/mine/package.json", JSON.stringify({ name: "mine", version: "0.1.0" }));
    expect(states()).toEqual([
      ["modules/email-post", "1.0.0", "missing"],
      ["themes/mine", "0.1.0", "own"],
    ]);
  });
});
