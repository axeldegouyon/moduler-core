import { describe, expect, it } from "vitest";
import { labelsOf, labelsToForget } from "./page-labels.js";

/** @returns Whether a CDN that forgets these pages by label forgets this one. */
const isForgotten = (path: string, pages: Parameters<typeof labelsToForget>[0]) => {
  const labels = labelsOf(path);
  return labelsToForget(pages).some((label) => labels.includes(label));
};

describe("the labels of the pages", () => {
  it("find a page by its address, by a prefix and with the whole store", () => {
    const pages = { paths: ["/en"], prefixes: ["/en/products/lamp"] };
    expect(isForgotten("/en", pages)).toBe(true);
    expect(isForgotten("/en/products/lamp", pages)).toBe(true);
    expect(isForgotten("/en/products/lamp/reviews", pages)).toBe(true);
    expect(isForgotten("/en/products/lamp-2", pages)).toBe(false);
    expect(isForgotten("/en/products", pages)).toBe(false);
    expect(isForgotten("/fr", pages)).toBe(false);
    expect(isForgotten("/fr/anything", "all")).toBe(true);
  });

  it("stay short, whatever address a visitor writes", () => {
    expect(labelsOf(`/en${"/a".repeat(100)}`)).toHaveLength(5);
    expect(labelsOf(`/${"a".repeat(5_000)}`)).toEqual(["/"]);
  });
});
