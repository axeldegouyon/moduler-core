import { describe, expect, it } from "vitest";
import { readAttribute, typedAttribute } from "./attributes";

describe("the characteristics of a product", () => {
  it("keep their kind", () => {
    for (const value of [["clay", "glass"], 12.5, true, "red"]) {
      expect(readAttribute(typedAttribute(value), value)).toEqual(value);
    }
  });

  it("become a text when they no longer are what they were", () => {
    expect(readAttribute("about 12", 12)).toBe("about 12");
    expect(readAttribute("maybe", true)).toBe("maybe");
  });

  it("are texts when they are new", () => {
    expect(readAttribute("12", undefined)).toBe("12");
  });
});
