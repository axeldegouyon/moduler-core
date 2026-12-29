import { describe, expect, it } from "vitest";
import { addDays, dayIn, startOfDay } from "./day.js";

it("gives the day of a place, not the one of the server", () => {
  const time = new Date("2026-01-31T23:30:00Z");
  expect(dayIn("UTC", time)).toBe("2026-01-31");
  expect(dayIn("Europe/Paris", time)).toBe("2026-02-01");
  expect(dayIn("America/New_York", new Date("2026-02-01T04:59:59Z"))).toBe("2026-01-31");
});

it("adds calendar days", () => {
  expect(addDays("2026-01-31", 30)).toBe("2026-03-02");
  expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
});

describe("startOfDay", () => {
  it.each([
    ["UTC", "2026-06-01", "2026-06-01T00:00:00.000Z"],
    ["Europe/Paris", "2026-01-15", "2026-01-14T23:00:00.000Z"],
    ["Asia/Tokyo", "2026-01-15", "2026-01-14T15:00:00.000Z"],
    ["Asia/Kolkata", "2026-01-15", "2026-01-14T18:30:00.000Z"],
    // The clocks change during these days, then at their very start.
    ["Europe/Paris", "2026-03-29", "2026-03-28T23:00:00.000Z"],
    ["Europe/Paris", "2026-10-25", "2026-10-24T22:00:00.000Z"],
    ["America/New_York", "2026-11-01", "2026-11-01T04:00:00.000Z"],
    ["America/Santiago", "2026-09-06", "2026-09-06T04:00:00.000Z"],
    ["America/Santiago", "2026-04-05", "2026-04-05T04:00:00.000Z"],
    ["America/Havana", "2026-11-01", "2026-11-01T04:00:00.000Z"],
  ])("finds it in %s on %s", (zone, day, start) =>
    expect(startOfDay(zone, day).toISOString()).toBe(start),
  );

  it("leaves no moment out, and counts none twice, all year long", () => {
    const zones = ["Europe/Paris", "America/Santiago", "Australia/Lord_Howe", "Africa/Cairo"];
    for (const zone of zones) {
      for (let day = "2026-01-01"; day < "2027-01-01"; day = addDays(day, 1)) {
        const start = startOfDay(zone, day);
        expect(dayIn(zone, start)).toBe(day);
        expect(dayIn(zone, new Date(+start - 1000))).toBe(addDays(day, -1));
      }
    }
  });
});
