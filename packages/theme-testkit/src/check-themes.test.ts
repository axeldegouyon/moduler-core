import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** @param store A store, or a theme, of `fixtures/`. @returns What the built command answers and shows. */
function run(store: string): { status: number | null; output: string } {
  const root = join(import.meta.dirname, "..");
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [join(root, "dist/main.js"), join(root, "fixtures", store)],
    { encoding: "utf8", env: { ...process.env, VITEST: undefined, NO_COLOR: "1" } },
  );
  return { status, output: stdout + stderr };
}

describe("the command", () => {
  it("accepts a complete theme", () => {
    const { status, output } = run("complete");
    expect(output).not.toContain("FAIL");
    expect(status).toBe(0);
  });

  it("says what a theme forgets", () => {
    const { status, output } = run("broken");
    expect(status).toBe(1);
    for (const rule of [
      "the theme hasty > says its name, its version",
      "the theme hasty > has the script install.ts",
      "the theme hasty > has the script remove.ts",
      "the theme hasty > gives a value to every variable",
      "the theme hasty > leads to the categories, the pages of the footer",
      "the theme hasty > has its texts in every language",
      "the theme hasty > only shows texts that it asks the store for",
      "the emails of the theme hasty > show everything the email holds",
    ]) {
      expect(output).toContain(rule);
    }
    expect(output).not.toContain("FAIL  the theme hasty > lists the products");
  });

  it("checks one theme alone", () => {
    const { status, output } = run("complete/local/themes/plain");
    expect(output).not.toContain("FAIL");
    expect(status).toBe(0);
  });

  it("says when there is no theme", () => {
    expect(run("nothing")).toMatchObject({
      status: 1,
      output: expect.stringContaining("No theme"),
    });
  });
});
