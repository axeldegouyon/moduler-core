import { describe, expect, it } from "vitest";
import { localMoment, momentOf } from "./days";

describe("the moments of the store", () => {
  it("are read and written in its time zone", () => {
    expect(momentOf("2026-07-01T09:30", "Europe/Paris")).toBe("2026-07-01T07:30:00.000Z");
    expect(localMoment("2026-07-01T07:30:00.000Z", "Europe/Paris")).toBe("2026-07-01T09:30");
    expect(momentOf("2026-01-01T00:00", "Asia/Tokyo")).toBe("2025-12-31T15:00:00.000Z");
  });

  it("stay the same around a change of the clocks", () => {
    for (const local of ["2026-03-29T01:59", "2026-03-29T03:00", "2026-10-25T04:00"]) {
      expect(localMoment(momentOf(local, "Europe/Paris"), "Europe/Paris")).toBe(local);
    }
  });

  it("are nothing without a day", () => {
    expect(momentOf(undefined, "Europe/Paris")).toBeNull();
    expect(localMoment(null, "Europe/Paris")).toBeNull();
  });
});
