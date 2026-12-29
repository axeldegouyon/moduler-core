import { describe, expect, it } from "vitest";
import { nextChargeAttempt } from "./retry.js";

describe("renewal dates", () => {
  it("spreads three attempts over seven days", () => {
    const retry = { attempts: 3, overDays: 7 };
    const start = new Date("2026-01-01T00:00:00Z");
    const second = nextChargeAttempt(1, retry, start)!;
    const third = nextChargeAttempt(2, retry, second)!;
    expect(third.toISOString()).toBe("2026-01-08T00:00:00.000Z");
    expect(nextChargeAttempt(3, retry, third)).toBeNull();
  });

  it("does not retry when the store allows one attempt", () => {
    expect(nextChargeAttempt(1, { attempts: 1, overDays: 7 }, new Date())).toBeNull();
  });
});
