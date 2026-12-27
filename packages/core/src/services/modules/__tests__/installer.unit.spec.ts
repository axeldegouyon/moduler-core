import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Installer, installerRequestSchema, MAX_ARCHIVE_BYTES } from "../installer";

const NOW = new Date("2026-12-27T10:00:00.000Z");
let folder: string;
const raise = jest.fn(async () => undefined);
const installer = (from: string | undefined = folder) =>
  new Installer({ folder: from, used: ["used"], alerts: { raise }, now: () => NOW });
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
  ...{ action: "install", names: ["x", "y"], isAutomatic: false, status },
  ...{ startedAt: "", finishedAt: null, lines: [], ...more },
});
const requests = () => readdirSync(join(folder, "requests"));

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "installer-"));
  mkdirSync(join(folder, "state"));
  mkdirSync(join(folder, "requests"));
  raise.mockClear();
});
afterEach(() => rmSync(folder, { recursive: true }));

describe("the installer of the server", () => {
  it("is not there without its folder, its state or its last sign of life", async () => {
    const without = new Installer({ folder: undefined, used: [], alerts: { raise } });
    expect(await without.view()).toMatchObject({ isAvailable: false });
    expect(await installer().view()).toMatchObject({ isAvailable: false, packages: [] });
    say({ seenAt: "2026-12-27T09:58:00.000Z" });
    expect(await installer().view()).toMatchObject({ isAvailable: false, packages: PACKAGES });
    await expect(installer().ask({ action: "check" })).rejects.toThrow("not run");
    writeFileSync(join(folder, "state/state.json"), "{");
    expect(await installer().view()).toMatchObject({ isAvailable: false });
  });

  it("says what can be updated, and what the store works with", async () => {
    say({});
    const { packages } = await installer().view();
    const names = (key: "canUpdate" | "isUsed") =>
      packages.filter((found) => found[key]).map(({ name }) => name);
    expect(names("canUpdate")).toEqual(["old"]);
    expect(names("isUsed")).toEqual(["used"]);
  });

  it("gets one request at a time", async () => {
    say({ job: job("running") });
    await expect(installer().ask({ action: "check" })).rejects.toThrow("busy");
    say({ job: job("done") });
    await installer().ask({ action: "install", names: ["new"] });
    expect(requests()).toEqual([expect.stringMatching(/^\d+-[\w-]+\.json$/)]);
    await expect(installer().ask({ action: "check" })).rejects.toThrow("busy");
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
  ] as const)("is not asked to %s %s, even among others", async (action, name) => {
    say({});
    const right = { install: "new", update: "old", remove: "last" }[action];
    await expect(installer().ask({ action, names: [right, name] })).rejects.toThrow(`${name}: `);
    expect(requests()).toEqual([]);
    await installer().ask({ action, names: [right] });
    expect(requests()).toHaveLength(1);
  });

  it("removes what came from an archive, with its data when the owner wants it", async () => {
    say({});
    await installer().ask({ action: "remove", names: ["file"], withData: true });
    expect(JSON.parse(readFileSync(join(folder, "requests", requests()[0]!), "utf8"))).toEqual({
      ...{ id: expect.any(String), action: "remove", names: ["file"], withData: true },
    });
  });

  it("gets an archive before the request that names it", async () => {
    say({});
    const zip = Buffer.concat([Buffer.from("PK\u0003\u0004"), Buffer.alloc(8)]);
    await expect(installer().askArchive(Buffer.from("text"))).rejects.toThrow(".zip");
    const large = Buffer.concat([zip, Buffer.alloc(MAX_ARCHIVE_BYTES)]);
    await expect(installer().askArchive(large)).rejects.toThrow("10 MB");
    expect(requests()).toEqual([]);
    await installer().askArchive(zip);
    const name = requests().find((file) => file.endsWith(".json"))!;
    const request = JSON.parse(readFileSync(join(folder, "requests", name), "utf8"));
    expect(request).toEqual({ id: expect.any(String), action: "archive" });
    expect(readFileSync(join(folder, "requests", `${request.id}.zip`))).toEqual(zip);
    await expect(installer().askArchive(zip)).rejects.toThrow("busy");
    say({ seenAt: "2026-12-27T09:58:00.000Z" });
    await expect(installer().askArchive(zip)).rejects.toThrow("not run");
  });

  it("is told to look for new versions, and whether to install them at night", async () => {
    say({});
    await installer().ask({ action: "automatic", isOn: true });
    const text = readFileSync(join(folder, "requests", requests()[0]!), "utf8");
    expect(JSON.parse(text)).toEqual({ id: expect.any(String), action: "automatic", isOn: true });
  });

  it.each([
    { action: "install" },
    { action: "install", names: [] },
    { action: "check", names: ["new"] },
    { action: "automatic" },
    { action: "deploy", names: ["new"] },
  ])("does not understand %j", (request) => {
    expect(installerRequestSchema.safeParse(request).success).toBe(false);
  });

  it("tells the operators once that the update of the night failed, and why", async () => {
    const lines = ["Preparing the images", "It does not build.", "Nothing changed."];
    const failed = { isAutomatic: true, lines, finishedAt: "2026-12-27T09:10:00.000Z" };
    say({ job: job("failed", failed) });
    await installer().alertFailure();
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
      await installer().alertFailure();
    }
    expect(raise).not.toHaveBeenCalled();
  });
});
