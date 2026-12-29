import { StoreError } from "../platform/errors.js";

/** Raised when the bank refuses a card. The customer has to choose another, or to pay in person. */
export class CardRefusedError extends StoreError {
  /** @param reason The code of the provider. */
  constructor(readonly reason: string) {
    super("not_allowed", `The card was refused: ${reason}`);
    this.name = "CardRefusedError";
  }
}
