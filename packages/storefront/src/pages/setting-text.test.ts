import { describe, expect, it } from "vitest";
import { storeConfig } from "../testing/fixtures.js";
import { settingText } from "./setting-text.js";

describe("settingText", () => {
  it("shows a setting in the language of the page", () => {
    const config = storeConfig();
    expect(settingText(config, "identity.name", "en")).toBe(config.identity.name);
    expect(settingText(config, "retention.consentDays", "en")).toBe("1,825");
    expect(settingText(config, "security.customerSessionDays", "en")).toBe("30");
  });

  it("shows a dash for what the store did not fill in, and nothing internal", () => {
    expect(settingText(storeConfig(), "identity.legalEntity.vatNumber", "en")).toBe("–");
    expect(settingText(storeConfig(), "security.adminPasswordLength", "en")).toBe("–");
  });
});
