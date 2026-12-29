import { describe, expect, it } from "vitest";
import { changedFields, describeChange } from "./admin-change.js";

describe("describeChange", () => {
  it.each([
    ["POST", "/admin/products", "products.create", null],
    ["POST", "/admin/products/prod_01ABCDEFGHIJ", "products.update", "prod_01ABCDEFGHIJ"],
    ["DELETE", "/admin/products/prod_01ABCDEFGHIJ", "products.delete", "prod_01ABCDEFGHIJ"],
    ["POST", "/admin/orders/order_01ABCDEFGHIJ/cancel", "orders.cancel", "order_01ABCDEFGHIJ"],
    ["POST", "/admin/settings", "settings.update", null],
    [
      "POST",
      "/admin/suppliers/sup_01ABCDEFGHIJ/activate",
      "suppliers.activate",
      "sup_01ABCDEFGHIJ",
    ],
    ["POST", "/admin/accounts", "accounts.create", null],
    ["POST", "/admin/emails/order_placed", "emails.update", "order_placed"],
    ["POST", "/admin/emails/order_placed/try", "emails.try", "order_placed"],
    ["POST", "/admin/accounts/me", "accounts.me.update", null],
  ])("names %s %s", (method, path, action, resourceId) => {
    expect(describeChange(method, path)).toEqual({ action, resourceId });
  });

  it("ignores what changes nothing", () => {
    expect(describeChange("GET", "/admin/orders")).toBeNull();
    expect(describeChange("POST", "/admin/emails/order_placed/preview")).toBeNull();
  });
});

describe("changedFields", () => {
  it("gives the names and never the values", () => {
    expect(changedFields({ email: "a@example.com", note: "x" })).toEqual(["email", "note"]);
    expect([changedFields(null), changedFields("text"), changedFields([1])]).toEqual([[], [], []]);
  });
});
