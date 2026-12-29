import type { Selectable } from "kysely";
import type {
  OrderStageEventTable,
  ShipmentTable,
  ShippingMethodTable,
  ShippingRateTable,
  SupplierOrderLineTable,
  SupplierOrderTable,
  SupplierProductTable,
  SupplierTable,
} from "./tables.js";

export type SupplierRecord = Selectable<SupplierTable>;
export type SupplierProductRecord = Selectable<SupplierProductTable>;
export type ShippingMethodRecord = Selectable<ShippingMethodTable>;
export type ShippingRateRecord = Selectable<ShippingRateTable>;
export type SupplierOrderRecord = Selectable<SupplierOrderTable>;
export type SupplierOrderLineRecord = Selectable<SupplierOrderLineTable>;
export type ShipmentRecord = Selectable<ShipmentTable>;
export type StageEventRecord = Selectable<OrderStageEventTable>;
