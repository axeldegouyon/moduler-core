/** Why a request is refused, with its HTTP status. */
const STATUSES = {
  invalid: 400,
  not_allowed: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  too_many_requests: 429,
  unavailable: 503,
} as const;
export type Refusal = keyof typeof STATUSES;

/** A refusal that the person who asked may read. Any other error stays in the logs. */
export class StoreError extends Error {
  /** @param type Why it is refused. @param message What the person reads. */
  constructor(
    readonly type: Refusal,
    message: string,
  ) {
    super(message);
    this.name = "StoreError";
  }

  /** The status of the HTTP answer. */
  get status(): (typeof STATUSES)[Refusal] {
    return STATUSES[this.type];
  }
}

/** @param message What is missing. @returns The error. */
export const notFound = (message: string): StoreError => new StoreError("not_found", message);
/** @param message What is wrong in what was sent. @returns The error. */
export const invalid = (message: string): StoreError => new StoreError("invalid", message);
/** @param message Why the state of the store refuses it. @returns The error. */
export const notAllowed = (message: string): StoreError => new StoreError("not_allowed", message);
/** @param message What someone else did meanwhile. @returns The error. */
export const conflict = (message: string): StoreError => new StoreError("conflict", message);
/** @param message What is asked first. @returns The error. */
export const unauthorized = (message: string): StoreError =>
  new StoreError("unauthorized", message);
/** @param message Why this person may not do it. @returns The error. */
export const forbidden = (message: string): StoreError => new StoreError("forbidden", message);
