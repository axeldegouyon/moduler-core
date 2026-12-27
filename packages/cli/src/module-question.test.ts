import { describe, expect, it, vi } from "vitest";
import { askModules } from "./module-question.js";
import type { CatalogEntry } from "./packages.js";
import { type ChoiceQuestion, EnvironmentPrompter, type Prompter } from "./prompter.js";

const entry = (name: string, more: Partial<CatalogEntry> = {}): CatalogEntry => ({
  ...{ name: `@modulerjs/${name}`, folder: name.replace("module-", "local/modules/") },
  ...{ description: "", version: null, latest: "1.0.0", next: null, state: "available", ...more },
});
const search = vi.fn(async () => [
  entry("module-email-smtp"),
  entry("module-payment-sandbox"),
  entry("module-cdn-fastly", { state: "installed" }),
  entry("module-cdn-late", { latest: null, next: "2.0.0" }),
  entry("theme-linen", { folder: "local/themes/linen" }),
]);
let asked: ChoiceQuestion | undefined;
const prompter = {
  isInteractive: true,
  choices: async (question: ChoiceQuestion) => {
    asked = question;
    return ["module-email-smtp"];
  },
} as unknown as Prompter;
const log = vi.fn();

describe("the first modules of a store", () => {
  it("are chosen among those that it can have", async () => {
    expect(await askModules(prompter, { search }, log)).toEqual(["module-email-smtp"]);
    expect(Object.keys(asked!.options)).toEqual(["module-email-smtp"]);
    await askModules(prompter, { search }, log, true);
    expect(Object.keys(asked!.options)).toEqual(["module-email-smtp", "module-payment-sandbox"]);
  });

  it("wait when npm does not answer, or has none", async () => {
    asked = undefined;
    search.mockRejectedValueOnce(new Error("no network")).mockResolvedValueOnce([]);
    expect(await askModules(prompter, { search }, log)).toEqual([]);
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining("npm run add"));
    expect(await askModules(prompter, { search }, log)).toEqual([]);
    expect(asked).toBeUndefined();
  });

  it("come from the environment when nobody is asked", async () => {
    search.mockClear();
    const silent = (text?: string) =>
      askModules(new EnvironmentPrompter({ MODULER_MODULES: text }), { search }, log);
    expect(await silent()).toEqual([]);
    expect(await silent("module-a, module-b")).toEqual(["module-a", "module-b"]);
    expect(search).not.toHaveBeenCalled();
  });
});
