import { describe, expect, it } from "vitest";
import { isWithdrawalOpen, withdrawalEnd } from "./withdrawal-period.js";

describe("withdrawal period", () => {
  const delivered = new Date("2026-01-01T18:00:00Z");

  it("is open before delivery and until the end of the last day", () => {
    expect(isWithdrawalOpen(null, 14, "UTC", new Date())).toBe(true);
    expect(isWithdrawalOpen(delivered, 14, "UTC", new Date("2026-01-15T23:59:59Z"))).toBe(true);
    expect(isWithdrawalOpen(delivered, 14, "UTC", new Date("2026-01-16T00:00:00Z"))).toBe(false);
  });

  it("ends at midnight where the store is", () => {
    // Already the 2nd in Paris.
    const late = new Date("2026-01-01T23:30:00Z");
    expect(withdrawalEnd(late, 14, "Europe/Paris").toISOString()).toBe("2026-01-16T23:00:00.000Z");
    expect(withdrawalEnd(late, 14, "America/New_York").toISOString()).toBe(
      "2026-01-16T05:00:00.000Z",
    );
  });
});
