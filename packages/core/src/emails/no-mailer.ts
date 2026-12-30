import type { TransactionalMailer } from "@moduler/contracts";

/** What sends the emails of a store that has not chosen how: nothing leaves. */
export const NO_MAILER: TransactionalMailer = { send: async () => undefined };
