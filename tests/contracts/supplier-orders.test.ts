import { describe, expect, it } from "vitest";
import { SandboxSupplierAdapter } from "../support/supplier/server.js";

const orderRequest = {
  reference: "1001",
  shippingMethodCode: "STANDARD",
  recipient: {
    firstName: "Sample",
    lastName: "Customer",
    address1: "1 Sample Street",
    postalCode: "75001",
    city: "Paris",
    countryCode: "fr",
  },
  lines: [{ supplierSku: "SKU-1", quantity: 1 }],
};
const catalog = [{ supplierSku: "SKU-1", unitCost: { amount: 3, currencyCode: "eur" }, stock: 5 }];

const createSandbox = (now?: () => Date) =>
  new SandboxSupplierAdapter({ callbackSecret: "test-secret", catalog, now });

describe("sandbox behaviour", () => {
  it("advances an order on its schedule", async () => {
    let now = new Date("2026-01-05T10:00:00Z");
    const sandbox = createSandbox(() => now);
    const { ref } = await sandbox.placeOrder({ ...orderRequest, idempotencyKey: "a" });
    const stageAfter = async (minutes: number) => {
      now = new Date(Date.parse("2026-01-05T10:00:00Z") + minutes * 60_000);
      return (await sandbox.getOrderSnapshot(ref)).stage;
    };
    expect(await stageAfter(0)).toBe("RECEIVED");
    expect(await stageAfter(3)).toBe("PREPARING");
    expect(await stageAfter(6)).toBe("SHIPPED");
    expect(await stageAfter(11)).toBe("DELIVERED");
  });

  it("fails on demand, then recovers without duplicating the order", async () => {
    const sandbox = createSandbox();
    sandbox.failNext(2);
    const request = { ...orderRequest, idempotencyKey: "a" };
    await expect(sandbox.placeOrder(request)).rejects.toMatchObject({ retryable: true });
    await expect(sandbox.placeOrder(request)).rejects.toThrow("unavailable");
    await sandbox.placeOrder(request);
    expect(sandbox.orderCount).toBe(1);
  });

  it("refuses an unknown SKU for good", async () => {
    const lines = [{ supplierSku: "NOPE", quantity: 1 }];
    await expect(
      createSandbox().placeOrder({ ...orderRequest, lines, idempotencyKey: "a" }),
    ).rejects.toMatchObject({ retryable: false });
  });

  it("accepts every SKU when it has no catalog, and says so", async () => {
    const sandbox = new SandboxSupplierAdapter({ callbackSecret: "test-secret" });
    expect(sandbox.capabilities().catalog).toBe(false);
    const lines = [{ supplierSku: "ANY", quantity: 1 }];
    const { ref } = await sandbox.placeOrder({ ...orderRequest, lines, idempotencyKey: "a" });
    expect((await sandbox.getOrderSnapshot(ref)).stage).toBe("RECEIVED");
  });
});
