import { describe, expect, it } from "vitest";
import { networkOf } from "../platform/network.js";
import { isAllowed } from "./permissions.js";
import { growingWait } from "./throttle.js";

describe("what a role may do", () => {
  const may = (role: Parameters<typeof isAllowed>[0], request: string) => {
    const [method, path] = request.split(" ") as [string, string];
    return isAllowed(role, method, path);
  };
  const check = (
    role: Parameters<typeof isAllowed>[0],
    allowed: readonly string[],
    refused: readonly string[],
  ) => {
    expect(allowed.filter((request) => !may(role, request))).toEqual([]);
    expect(refused.filter((request) => may(role, request))).toEqual([]);
  };

  it("gives owners everything, also what a later version adds", () => {
    const requests = ["POST /admin/settings", "POST /admin/accounts", "GET /admin/logs/audit"];
    check("OWNER", [...requests, "DELETE /admin/something-new/x"], []);
  });

  it("keeps managers out of the accounts, the settings and the modules", () => {
    check(
      "MANAGER",
      ["POST /admin/products", "POST /admin/orders/order_1/cancel", "POST /admin/sales"],
      [
        ...["GET /admin/accounts", "GET /admin/logs/auth", "GET /admin/settings"],
        ...["POST /admin/webhooks", "POST /admin/store"],
        ...["GET /admin/modules", "GET /admin/something-new"],
      ],
    );
  });

  it("gives support the orders and the customers only", () => {
    check(
      "SUPPORT",
      [
        ...["GET /admin/orders", "POST /admin/orders/order_1/refunds", "GET /admin/products"],
        ...["POST /admin/customers/cus_1", "GET /admin/store"],
      ],
      [
        ...["POST /admin/products/prod_1", "GET /admin/emails", "GET /admin/affiliates"],
        ...["GET /admin/pages", "POST /admin/media", "GET /admin/accounts"],
      ],
    );
  });

  it("leaves their own profile to people without a role, and nothing else", () => {
    check(
      null,
      ["POST /admin/accounts/me"],
      ["GET /admin/orders", "GET /admin/accounts/me/../../orders"],
    );
  });

  it("follows what a feature says of its own parts, never of the core", () => {
    const features = new Map([
      ["parcels", "management"],
      ["parcels/labels", "care"],
      ["parcels/rates", "owners"],
      ["accounts", "care"],
    ] as const);
    const may = (role: "MANAGER" | "SUPPORT", path: string) =>
      isAllowed(role, "POST", `/admin/${path}`, features);
    expect(may("SUPPORT", "parcels/labels/1")).toBe(true);
    expect(may("SUPPORT", "parcels/zones")).toBe(false);
    expect(may("MANAGER", "parcels")).toBe(true);
    expect(may("MANAGER", "parcels/rates")).toBe(false);
  });

  it("is not misled by the way a path is written", () => {
    const paths = ["ORDERS/../accounts", "/accounts", "orders%2f..%2faccounts", "Accounts"];
    check(
      "SUPPORT",
      [],
      paths.map((path) => `GET /admin/${path}`),
    );
  });
});

describe("the waits", () => {
  it("doubles up to a limit", () => {
    const wait = (failures: number) => growingWait(failures, 5, 5, 900);
    expect([0, 4, 5, 6, 12, 13, 500].map(wait)).toEqual([0, 0, 5, 10, 640, 900, 900]);
  });

  it("treats the addresses of one IPv6 network as one", () => {
    expect(networkOf("2001:db8:0:1::1")).toBe(networkOf("2001:0db8:0000:0001:ffff:1:2:3"));
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0");
    expect(networkOf("2001:db8:0:2::1")).not.toBe(networkOf("2001:db8:0:1::1"));
    expect(networkOf("::ffff:192.0.2.1")).toBe("192.0.2.1");
    expect(networkOf("192.0.2.1")).toBe("192.0.2.1");
  });
});
