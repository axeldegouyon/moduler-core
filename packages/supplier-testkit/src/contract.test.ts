import type { SupplierCapabilities } from "@modulerjs/config";
import { SandboxSupplierAdapter } from "@modulerjs/module-supplier-sandbox/server";
import { describe, expect, it } from "vitest";
import { supplierContract, type SupplierHarness } from "./contract.js";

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

const createSandbox = (capabilities?: Partial<SupplierCapabilities>) =>
  new SandboxSupplierAdapter({ callbackSecret: "test-secret", catalog, capabilities });

const harness = (capabilities?: Partial<SupplierCapabilities>) => (): SupplierHarness => {
  const gateway = createSandbox(capabilities);
  return {
    gateway,
    orderRequest,
    setSupplierStatus: async (ref, status) => gateway.setStatus(ref, status),
    countOrders: async () => gateway.orderCount,
    signCallback: (ref) => gateway.signCallback(ref),
  };
};

describe("sandbox adapter contract", () => {
  for (const { name, run } of supplierContract(harness())) it(name, run);
});

describe("sandbox adapter contract, without optional capabilities", () => {
  const none = { cancel: false, returns: false, catalog: false, callbacks: false };
  for (const { name, run } of supplierContract(harness(none))) it(name, run);
});

describe("contract suite", () => {
  it("fails an adapter that duplicates orders on retry", async () => {
    const broken = () => {
      const base = harness()();
      const place = base.gateway.placeOrder.bind(base.gateway);
      base.gateway.placeOrder = (request) =>
        place({ ...request, idempotencyKey: crypto.randomUUID() });
      return base;
    };
    const check = supplierContract(broken).find(({ name }) => name.includes("idempotency"));
    await expect(check!.run()).rejects.toThrow();
  });
});
