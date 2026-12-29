import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_ARCHIVE_BYTES, PackagesDesk, packagesRequestSchema } from "./packages.js";

const NOW = new Date("2026-12-27T10:00:00.000Z");
let folder: string;
const raise = vi.fn(async () => undefined);
const desk = () => new PackagesDesk({ folder, used: ["used"], alerts: { raise }, now: () => NOW });
const one = (name: string, version: string | null, latest: string | null, state: string) => ({
  ...{ name, folder: name, description: "", version, latest, next: null, state },
});
const PACKAGES = [
  one("new", null, "1.0.0", "available"),
  one("late", null, null, "available"),
  one("old", "1.0.0", "1.1.0", "installed"),
  one("last", "1.0.0", "1.0.0", "installed"),
  one("used", "1.0.0", "1.0.0", "installed"),
  one("own", "1.0.0", null, "own"),
  one("file", "1.0.0", null, "archive"),
];
const say = (state: object) =>
  writeFileSync(
    join(folder, "state/state.json"),
    JSON.stringify({
      ...{ seenAt: NOW.toISOString(), checkedAt: null, isAutomatic: false, job: null },
      packages: PACKAGES,
      ...state,
    }),
  );
const job = (status: string, more = {}) => ({
  ...{ names: ["x", "y"], isAutomatic: false, status },
  ...{ startedAt: "", finishedAt: null, lines: [], ...more },
});
const requests = () => readdirSync(join(folder, "requests"));

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "packages-"));
  mkdirSync(join(folder, "state"));
  mkdirSync(join(folder, "requests"));
  raise.mockClear();
});
afterEach(() => rmSync(folder, { recursive: true }));

const request = () => {
  const name = requests().find((file) => file.endsWith(".json"))!;
  return JSON.parse(readFileSync(join(folder, "requests", name), "utf8")) as object;
};
const change = (action: "install" | "update" | "remove", ...names: string[]) =>
  desk().ask({ action: "change", tasks: names.map((name) => ({ action, name })) });

describe("the changes that the server does", () => {
  it("are not possible where nothing ever ran", async () => {
    const without = new PackagesDesk({ folder: undefined, used: [], alerts: { raise } });
    expect(await without.view()).toMatchObject({ isAvailable: false });
    expect(await desk().view()).toMatchObject({ isAvailable: false, packages: [] });
    await expect(desk().ask({ action: "check" })).rejects.toThrow("does not take changes");
    writeFileSync(join(folder, "state/state.json"), "{");
    expect(await desk().view()).toMatchObject({ isAvailable: false });
    // The command stops between two requests.
    say({ seenAt: "2026-12-20T00:00:00.000Z" });
    expect(await desk().view()).toMatchObject({ isAvailable: true, packages: PACKAGES });
  });

  it("say what can be updated, and what the store works with", async () => {
    say({});
    const { packages } = await desk().view();
    const names = (key: "canUpdate" | "isUsed") =>
      packages.filter((found) => found[key]).map(({ name }) => name);
    expect(names("canUpdate")).toEqual(["old"]);
    expect(names("isUsed")).toEqual(["used"]);
  });

  it("come one after the other", async () => {
    say({ job: job("running") });
    await expect(desk().ask({ action: "check" })).rejects.toThrow("not finished");
    say({ job: job("done") });
    await change("install", "new");
    expect(requests()).toEqual([expect.stringMatching(/^\d+-[\w-]+\.json$/)]);
    expect(await desk().view()).toMatchObject({ isWaiting: true });
    await expect(desk().ask({ action: "check" })).rejects.toThrow("not finished");
  });

  it("can start again after one that the server lost", async () => {
    say({ job: job("running"), seenAt: "2026-12-27T09:58:00.000Z" });
    expect((await desk().view()).job).toMatchObject({ status: "failed" });
    await change("install", "new");
    expect(requests()).toHaveLength(1);
  });

  it.each([
    ["install", "old"],
    ["install", "unknown"],
    ["install", "late"],
    ["update", "new"],
    ["update", "last"],
    ["update", "own"],
    ["update", "file"],
    ["remove", "new"],
    ["remove", "own"],
    ["remove", "used"],
  ] as const)("never %s %s, even among others", async (action, name) => {
    say({});
    const right = { install: "new", update: "old", remove: "last" }[action];
    await expect(change(action, right, name)).rejects.toThrow(`${name}: `);
    expect(requests()).toEqual([]);
    await change(action, right);
    expect(requests()).toHaveLength(1);
  });

  it("are one request, whatever they are", async () => {
    say({});
    const zip = Buffer.concat([Buffer.from("PK\u0003\u0004"), Buffer.alloc(8)]);
    const archive = await desk().keepArchive(zip);
    expect(readFileSync(join(folder, "requests", `${archive}.zip`))).toEqual(zip);
    const tasks = [
      { action: "install" as const, name: "new" },
      { action: "update" as const, name: "old" },
      { action: "remove" as const, name: "file", withData: true },
      { action: "install" as const, archive },
    ];
    await desk().ask({ action: "change", tasks });
    expect(requests()).toHaveLength(2);
    expect(request()).toEqual({ id: expect.any(String), action: "change", tasks });
    await expect(desk().keepArchive(zip)).rejects.toThrow("not finished");
  });

  it("take no archive that is something else or too large", async () => {
    say({});
    await expect(desk().keepArchive(Buffer.from("text"))).rejects.toThrow(".zip");
    const large = Buffer.concat([Buffer.from("PK\u0003\u0004"), Buffer.alloc(MAX_ARCHIVE_BYTES)]);
    await expect(desk().keepArchive(large)).rejects.toThrow("10 MB");
    expect(requests()).toEqual([]);
  });

  it("look for new versions, and install them at night when the owner wants it", async () => {
    say({});
    await desk().ask({ action: "automatic", isOn: true });
    expect(request()).toEqual({ id: expect.any(String), action: "automatic", isOn: true });
  });

  it.each([
    { action: "change" },
    { action: "change", tasks: [] },
    { action: "change", tasks: [{ action: "deploy", name: "new" }] },
    { action: "change", tasks: [{ action: "remove", archive: crypto.randomUUID() }] },
    { action: "change", tasks: [{ action: "install", archive: "../../state/state" }] },
    { action: "check", tasks: [{ action: "install", name: "new" }] },
    { action: "automatic" },
  ])("cannot be %j", (body) => {
    expect(packagesRequestSchema.safeParse(body).success).toBe(false);
  });

  it("tells the operators once that the update of the night failed, and why", async () => {
    const lines = ["Preparing the images", "It does not build.", "Nothing changed."];
    const failed = { isAutomatic: true, lines, finishedAt: "2026-12-27T09:10:00.000Z" };
    say({ job: job("failed", failed) });
    await desk().alertFailure();
    expect(raise).toHaveBeenCalledWith("moduleUpdateFailed", {
      names: "x, y",
      reason: lines.at(-1),
    });
    raise.mockClear();
    for (const other of [
      job("failed", { ...failed, finishedAt: "2026-12-27T08:50:00.000Z" }),
      job("failed", { ...failed, isAutomatic: false }),
      job("done", failed),
      null,
    ]) {
      say({ job: other });
      await desk().alertFailure();
    }
    expect(raise).not.toHaveBeenCalled();
  });
});
