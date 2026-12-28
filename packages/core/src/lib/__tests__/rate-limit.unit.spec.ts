import { RateLimiter, type RequestCounter } from "../rate-limit";

describe("RateLimiter", () => {
  const counter: jest.Mocked<RequestCounter> = { count: jest.fn() };
  beforeEach(() => counter.count.mockReset());

  it("refuses the requests over the limit", async () => {
    const limiter = new RateLimiter(counter);
    for (const count of [1, 2, 3]) counter.count.mockResolvedValueOnce(count);
    const accepted = [];
    for (let request = 0; request < 3; request++) accepted.push(await limiter.accept("a", 2));
    expect(accepted).toEqual([true, true, false]);
    expect(counter.count).toHaveBeenCalledWith("a");
  });

  it("lets every request pass while the counts are away, and says it once", async () => {
    const failures: string[] = [];
    const limiter = new RateLimiter(counter, ({ message }) => failures.push(message));
    counter.count.mockRejectedValue(new Error("away"));
    expect([await limiter.accept("a", 0), await limiter.accept("a", 0)]).toEqual([true, true]);
    expect(failures).toEqual(["away"]);
    counter.count.mockResolvedValueOnce(3);
    expect(await limiter.accept("a", 2)).toBe(false);
    await limiter.accept("a", 2);
    expect(failures).toEqual(["away", "away"]);
  });

  it("has no limit without anything that counts", async () => {
    expect(await new RateLimiter().accept("a", 0)).toBe(true);
  });
});
