import {
  decimalsOf,
  type KnownPayment,
  type PaymentAdapter,
  type PaymentReport,
  type PaymentRequest,
} from "@moduler/contracts";

/** Between the parts of a reference. */
const SEPARATOR = "|";

/**
 * The payment of a store that does not ask for any: an order is placed at once, and nobody pays.
 * It keeps nothing, so its references say everything.
 */
export class FreeOrders implements PaymentAdapter {
  /** @inheritdoc */
  async open({ id, amount, currencyCode }: PaymentRequest): Promise<PaymentReport> {
    return reportOf([id, amount.toFixed(decimalsOf(currencyCode)), currencyCode].join(SEPARATOR));
  }

  /** @inheritdoc */
  async read(ref: string): Promise<PaymentReport> {
    return reportOf(ref);
  }

  /** @inheritdoc */
  async capture({ ref }: KnownPayment): Promise<PaymentReport> {
    return reportOf(ref);
  }

  /** @inheritdoc */
  async refund(): Promise<void> {
    // Nobody paid.
  }

  /** @inheritdoc */
  async cancel({ ref }: KnownPayment): Promise<PaymentReport> {
    return { ...reportOf(ref), status: "CANCELLED" };
  }

  /** @inheritdoc */
  async readWebhook(): Promise<null> {
    return null;
  }
}

/** @param ref A reference. @returns The payment that it describes, which is paid. */
function reportOf(ref: string): PaymentReport {
  const [, amount, currencyCode] = ref.split(SEPARATOR) as [string, string, string];
  return {
    ...{ ref, status: "PAID", amount: Number(amount), currencyCode },
    ...{ captureRef: ref, refusal: null, cardId: null, next: null },
  };
}
