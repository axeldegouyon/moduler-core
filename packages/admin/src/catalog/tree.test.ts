import { expect, it } from "vitest";
import { pathsOf } from "./tree";

it("puts each category after the one that holds it", () => {
  const categories = [
    { id: "lamps", parent_id: "home", name: "Lamps" },
    { id: "garden", parent_id: null, name: "Garden" },
    { id: "home", parent_id: null, name: "Home" },
    { id: "desk", parent_id: "lamps", name: "Desk" },
  ];
  expect(pathsOf(categories).map(({ depth, path }) => [depth, path])).toEqual([
    [0, "Garden"],
    [0, "Home"],
    [1, "Home / Lamps"],
    [2, "Home / Lamps / Desk"],
  ]);
});
