import { describe, expect, it } from "vitest";
import { mapText, parseText, plainText } from "./text.js";

describe("parseText", () => {
  it("reads paragraphs, lists and marks", () => {
    const text = parseText(
      "Hello **Anna**,\nit is *here*.\n\n- one\n- [two](https://example.com/a?b=1)\n\n1. first\n2) second",
    );
    expect(text).toEqual([
      {
        type: "paragraph",
        content: [
          "Hello ",
          { type: "strong", content: ["Anna"] },
          ",\nit is ",
          { type: "emphasis", content: ["here"] },
          ".",
        ],
      },
      {
        type: "list",
        isOrdered: false,
        items: [["one"], [{ type: "link", url: "https://example.com/a?b=1", content: ["two"] }]],
      },
      { type: "list", isOrdered: true, items: [["first"], ["second"]] },
    ]);
  });

  it.each([
    "<script>alert(1)</script>",
    "[here](javascript:alert(1))",
    "[here](/relative)",
    "[here](https://example.com/{token})",
    "2 * 3 * 4",
    "**never closed",
  ])("keeps %s as plain text", (words) => {
    expect(parseText(words)).toEqual([{ type: "paragraph", content: [words] }]);
  });

  it("ends in time, whatever is written", () => {
    const started = Date.now();
    for (const start of ["*", "**", "[", "[a](https://", "1. ", "* a"])
      parseText(start.repeat(5_000));
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe("mapText", () => {
  it("leaves out the paragraph and the line of a list that lack something", () => {
    const text = parseText("keep\n\n**drop** it\n\n- keep\n- drop\n\n- drop");
    const changed = mapText(text, (words) => (words === "drop" ? null : words));
    expect(plainText(changed)).toEqual(["keep", "- keep"]);
  });
});

describe("plainText", () => {
  it("shows where the links lead", () => {
    const text = parseText(
      "[Us](https://example.com) or [mail](mailto:a@example.com)\n\n1. a\n2. b",
    );
    expect(plainText(text)).toEqual([
      "Us (https://example.com) or mail (a@example.com)",
      "1. a\n2. b",
    ]);
  });
});
