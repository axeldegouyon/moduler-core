import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Installer } from "../installer";

const NOW = new Date("2026-12-27T10:00:00.000Z");
let folder: string;
const installer = () => new Installer(folder, () => NOW);
const one = (name: string, version: string | null, latest: string | null, state: string) => ({
  ...{ name, folder: name, description: "", version, latest, state },
});
const PACKAGES = [
  one("new", null, "1.0.0", "available"),
  one("old", "1.0.0", "1.1.0", "installed"),
  one("last", "1.0.0", "1.0.0", "installed"),
  one("mine", "1.0.0", "1.1.0", "changed"),
  one("own", "1.0.0", null, "own"),
];
const say = (state: object) =>
  writeFileSync(
    join(folder, "state/state.json"),
    JSON.stringify({ seenAt: NOW.toISOString(), job: null, packages: PACKAGES, ...state }),
  );
const job = (status: string) => ({
  ...{ action: "install", name: "x", status, startedAt: "", finishedAt: null, lines: [] },
});

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "installer-"));
  mkdirSync(join(folder, "state"));
  mkdirSync(join(folder, "requests"));
});
afterEach(() => rmSync(folder, { recursive: true }));

describe("the installer of the server", () => {
  it("is not there without its folder, its state or its last sign of life", async () => {
    expect(await new Installer(undefined).view()).toMatchObject({ isAvailable: false });
    expect(await installer().view()).toMatchObject({ isAvailable: false, packages: [] });
    say({ seenAt: "2026-12-27T09:58:00.000Z" });
    expect(await installer().view()).toMatchObject({ isAvailable: false, packages: PACKAGES });
    await expect(installer().ask({ action: "install", name: "new" })).rejects.toThrow("not run");
    writeFileSync(join(folder, "state/state.json"), "{");
    expect(await installer().view()).toMatchObject({ isAvailable: false });
  });

  it("gets one request at a time", async () => {
    say({ job: job("running") });
    await expect(installer().ask({ action: "install", name: "new" })).rejects.toThrow("Another");
    say({ job: job("done") });
    await installer().ask({ action: "install", name: "new" });
    expect(readdirSync(join(folder, "requests"))).toEqual([
      expect.stringMatching(/^\d+-[\w-]+\.json$/),
    ]);
    await expect(installer().ask({ action: "install", name: "new" })).rejects.toThrow("Another");
  });

  it.each([
    ["install", "old"],
    ["install", "unknown"],
    ["update", "new"],
    ["update", "last"],
    ["update", "mine"],
    ["update", "own"],
  ] as const)("is not asked to %s %s", async (action, name) => {
    say({});
    await expect(installer().ask({ action, name })).rejects.toThrow("nothing to");
    await installer().ask({ action: "update", name: "old" });
  });
});
