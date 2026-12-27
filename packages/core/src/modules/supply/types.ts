import type { FulfilmentStage, SupplierOrderSnapshot, Tracking } from "@modulerjs/config";
import type { DateRange } from "./domain/delivery-estimator";

/** Who says that a stage is reached: `store` when the order never leaves for a supplier. */
export type StageSource = "callback" | "poll" | "operator" | "store";

export interface PlaceSupplierOrderInput {
  orderId: string;
  shippingMethodId: string;
  shippingCost: number;
  currencyCode: string;
  estimate: DateRange;
  idempotencyKey: string;
  lines: {
    orderLineItemId: string;
    supplierProductId: string;
    quantity: number;
    unitCost: number;
    currencyCode: string;
  }[];
}

export interface ApplySnapshotInput {
  supplierOrderId: string;
  snapshot: SupplierOrderSnapshot;
  source: StageSource;
  operatorId?: string;
}

export interface SetStageInput {
  supplierOrderId: string;
  stage: FulfilmentStage;
  /** A parcel to add. */
  parcel?: Tracking;
  source: "operator" | "store";
  operatorId?: string;
}

export interface SnapshotOutcome {
  orderId: string;
  /** The stage newly reached, or null when progress did not change. */
  stage: FulfilmentStage | null;
  /** How many times the order had already reached this stage. */
  timesBefore: number;
  occurredAt: Date;
  holdStarted: boolean;
  newTrackingNumbers: string[];
}

export interface RateChange {
  methodCode: string;
  countryCode: string;
  weightFromG: number;
  previousCost: number;
  newCost: number;
  changePercent: number;
}

export interface SyncReport {
  methods: number;
  rates: number;
  /** Changes above the store's alert threshold. */
  alerts: RateChange[];
}
