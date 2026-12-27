import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandError } from "./env-file.js";
import { Installer, installerFolders, type InstallerState } from "./installer.js";
import type { CatalogEntry } from "./packages.js";

const NAME = "@modulerjs/module-email-post";
const ENTRY: CatalogEntry = {
  name: NAME,
  folder: "modules/email-post",
  description: "",
  version: null,
  latest: "1.0.0",
  state: "available",
};
let root: string;
let now: Date;
const catalog = vi.fn<() => Promise<CatalogEntry[]>>();
const install =
  vi.fn<(action: string, name: string, log: (line: string) => void) => Promise<void>>();
const installer = () => new Installer(root, { catalog, install, now: () => now });
const state = () =>
  JSON.parse(
    readFileSync(join(root, ".store/installer/state/state.json"), "utf8"),
  ) as InstallerState;
const requests = () => join(root, ".store/installer/requests");
const ask = (body: unknown, file = "1.json") =>
  writeFileSync(join(requests(), file), typeof body === "string" ? body : JSON.stringify(body));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "store-"));
  installerFolders(root);
  now = new Date("2026-12-27T10:00:00.000Z");
  catalog.mockReset().mockResolvedValue([ENTRY]);
  install.mockReset().mockResolvedValue();
  vi.spyOn(console, "log").mockReturnValue();
  vi.spyOn(console, "error").mockReturnValue();
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true });
});

describe("the installer", () => {
  it("installs what the admin asks for, once, and says how it went", async () => {
    install.mockImplementation(async (_action, _name, log) => {
      log("Building");
      expect(state().job).toMatchObject({ status: "running", lines: ["Building"] });
    });
    ask({ id: "one", action: "install", name: NAME });
    const service = installer();
    expect(await service.work()).toBe(true);
    expect(install).toHaveBeenCalledWith("install", NAME, expect.any(Function));
    expect(state()).toMatchObject({
      seenAt: now.toISOString(),
      job: { id: "one", action: "install", name: NAME, status: "done", lines: ["Building"] },
      packages: [ENTRY],
    });
    expect(await service.work()).toBe(false);
    expect(install).toHaveBeenCalledTimes(1);
  });

  it("tells the operator why it failed, and nothing about a defect", async () => {
    const service = installer();
    install.mockRejectedValueOnce(new CommandError("npm did not answer."));
    ask({ id: "one", action: "update", name: NAME });
    await service.work();
    expect(state().job).toMatchObject({ status: "failed", lines: ["npm did not answer."] });
    install.mockRejectedValueOnce(new Error("/home/somebody/secret"));
    ask({ id: "two", action: "update", name: NAME });
    await service.work();
    expect(state().job).toMatchObject({
      status: "failed",
      lines: ["Something unexpected happened."],
    });
  });

  it.each<[string, unknown]>([
    ["another scope", { id: "a", action: "install", name: "@someone/module-email-post" }],
    ["an option of npm", { id: "a", action: "install", name: "--registry=http://x" }],
    ["a path", { id: "a", action: "install", name: "@modulerjs/module-../../x" }],
    ["another action", { id: "a", action: "deploy", name: NAME }],
    ["another id", { id: "../a", action: "install", name: NAME }],
    ["something else", "null"],
    ["half a request", "{"],
    ["a long file", " ".repeat(5000)],
  ])("ignores and deletes %s", async (_name, body) => {
    ask(body);
    await installer().work();
    expect(install).not.toHaveBeenCalled();
    expect(readdirSync(requests())).toEqual([]);
  });

  it("does not follow a link, and leaves a request that is being written", async () => {
    const target = join(root, "target.json");
    writeFileSync(target, JSON.stringify({ id: "a", action: "install", name: NAME }));
    symlinkSync(target, join(requests(), "1.json"));
    ask("{", "2");
    await installer().work();
    expect(install).not.toHaveBeenCalled();
    expect(existsSync(target)).toBe(true);
    expect(readdirSync(requests())).toEqual(["2"]);
  });

  it("looks for new versions every hour, and keeps the list when npm does not answer", async () => {
    const service = installer();
    await service.work();
    await service.work();
    expect(catalog).toHaveBeenCalledTimes(1);
    now = new Date(now.getTime() + 3_600_000);
    catalog.mockRejectedValueOnce(new CommandError("no network"));
    await service.work();
    expect(catalog).toHaveBeenCalledTimes(2);
    expect(state().packages).toEqual([ENTRY]);
  });

  it("says that a job did not end when the service was stopped", async () => {
    install.mockReturnValue(new Promise(() => undefined));
    ask({ id: "one", action: "install", name: NAME });
    void installer().work();
    expect(state().job!.status).toBe("running");
    installer();
    expect(state().job).toMatchObject({ status: "failed", finishedAt: now.toISOString() });
  });
});
