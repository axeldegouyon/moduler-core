import { RateLimiter, type RequestCounter } from "../rate-limit";

describe("RateLimiter", () => {
  beforeEach(() => jest.useFakeTimers({ now: 1000 }));
  afterEach(() => jest.useRealTimers());

  it("refuses requests over the limit until the next minute, per key", async () => {
    const limiter = new RateLimiter();
    const accepted = await Promise.all([1, 2, 3].map(() => limiter.accept("a", 2)));
    expect(accepted).toEqual([true, true, false]);
    expect(await limiter.accept("b", 2)).toBe(true);
    jest.setSystemTime(61_000);
    expect(await limiter.accept("a", 2)).toBe(true);
  });

  it("keeps a bounded number of keys", async () => {
    const limiter = new RateLimiter();
    for (let key = 0; key < 50_001; key++) await limiter.accept(String(key), 1);
    expect(await limiter.accept("50000", 1)).toBe(false);
    expect(await limiter.accept("0", 1)).toBe(true);
  });

  it("still limits while the shared counts are away, and says it once", async () => {
    const shared: jest.Mocked<RequestCounter> = { count: jest.fn() };
    const failures: string[] = [];
    const limiter = new RateLimiter(shared, ({ message }) => failures.push(message));
    shared.count.mockResolvedValue(3);
    expect(await limiter.accept("a", 2)).toBe(false);
    shared.count.mockRejectedValue(new Error("away"));
    expect([await limiter.accept("a", 1), await limiter.accept("a", 1)]).toEqual([true, false]);
    expect(failures).toEqual(["away"]);
    shared.count.mockResolvedValueOnce(1);
    expect(await limiter.accept("a", 1)).toBe(true);
    await limiter.accept("a", 1);
    expect(failures).toEqual(["away", "away"]);
  });
});
