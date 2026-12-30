import type { Selectable } from "@moduler/core/module";
import type {
  ShipmentTable,
  ShippingMethodTable,
  ShippingRateTable,
  SupplierOrderLineTable,
  SupplierOrderTable,
  SupplierProductTable,
  SupplierTable,
} from "../tables.ts";

export type SupplierRecord = Selectable<SupplierTable>;
export type SupplierProductRecord = Selectable<SupplierProductTable>;
export type ShippingMethodRecord = Selectable<ShippingMethodTable>;
export type ShippingRateRecord = Selectable<ShippingRateTable>;
export type SupplierOrderRecord = Selectable<SupplierOrderTable>;
export type SupplierOrderLineRecord = Selectable<SupplierOrderLineTable>;
export type ShipmentRecord = Selectable<ShipmentTable>;
