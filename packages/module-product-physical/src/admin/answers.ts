import type { Item, Of, Titled } from "@moduler/sdk/admin";
import type { PhysicalDesk } from "../orders/desk.ts";
import type { Returns } from "../orders/returns.ts";
import type { Stock } from "../stock/stock.ts";
import type { SupplierDesk } from "../supply/desk.ts";

/** What the routes of the admin answer. */
export type ToShipList = Of<PhysicalDesk["list"]> & { is_external: boolean };
/** What has to be shipped of an order. */
export type PhysicalOrder = Item<ToShipList["orders"]>;
export type ReturnedParcel = Item<Of<Returns["ofOrder"]>>;
export type StockList = { levels: Titled<Of<Stock["list"]>["levels"]>; count: number };
export type Suppliers = Of<SupplierDesk["list"]>;
export type SupplierPage = Of<SupplierDesk["read"]>;
export type SupplierRates = Of<SupplierDesk["rates"]>;
