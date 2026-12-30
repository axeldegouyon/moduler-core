import { describe, expect, it } from "vitest";
import { nextChargeAttempt } from "./retry.ts";

describe("nextChargeAttempt", () => {
  it("spreads three attempts over seven days", () => {
    const schedule = { retryAttempts: 3, retryDays: 7 };
    const start = new Date("2026-01-01T00:00:00Z");
    const second = nextChargeAttempt(1, schedule, start)!;
    const third = nextChargeAttempt(2, schedule, second)!;
    expect(third.toISOString()).toBe("2026-01-08T00:00:00.000Z");
    expect(nextChargeAttempt(3, schedule, third)).toBeNull();
  });

  it("does not retry when the store allows one attempt", () => {
    const schedule = { retryAttempts: 1, retryDays: 7 };
    expect(nextChargeAttempt(1, schedule, new Date())).toBeNull();
  });
});
