import { expect, it } from "vitest";
import { withdrawalEnd } from "./withdrawal-period.js";

it("ends the withdrawal period at midnight where the store is", () => {
  // Already the 2nd in Paris.
  const late = new Date("2026-01-01T23:30:00Z");
  expect(withdrawalEnd(late, 14, "Europe/Paris").toISOString()).toBe("2026-01-16T23:00:00.000Z");
  expect(withdrawalEnd(late, 14, "America/New_York").toISOString()).toBe(
    "2026-01-16T05:00:00.000Z",
  );
});
