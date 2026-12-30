import {
  type EmailCopy,
  type EmailModel,
  type EmailSet,
  type EmailValue,
  textsFor,
} from "@moduler/contracts";
import { EMAILS } from "../i18n/index.js";
import { notFound } from "../platform/errors.js";

/** What the text of every email can show. */
const SHARED_VALUES = {
  store_name: { sample: "Sample store" },
  support_email: { sample: "help@example.com" },
} as const satisfies Record<string, EmailValue>;

const firstName: EmailValue = { sample: "Anna", isOptional: true };
const orderValues: EmailModel["values"] = {
  order_number: { sample: 1001, isEssential: true },
  first_name: firstName,
  total_text: { sample: "54.90 €" },
};
const deliveryValues: EmailModel["values"] = {
  ...orderValues,
  estimated_from: { sample: "2026-01-12", format: "date", isOptional: true },
  estimated_to: { sample: "2026-01-15", format: "date", isOptional: true },
};
const order = { group: "orders", link: "status_url", blocks: ["items"] } as const;
const signIn = {
  link: "sign_in_url",
  values: { valid_minutes: { sample: 30 } },
} as const;

/** The emails of the core, by name. */
export const MODELS = {
  order_placed: {
    ...order,
    values: { ...deliveryValues, total_text: { sample: "54.90 €", isEssential: true } },
  },
  order_preparing: { ...order, values: deliveryValues },
  order_shipped: { ...order, blocks: ["trackings", "items"], values: deliveryValues },
  order_delivered: { ...order, values: orderValues },
  order_cancelled: { ...order, values: orderValues },
  order_refunded: {
    ...order,
    values: {
      ...orderValues,
      order_number: { sample: 1001 },
      refunded_text: { sample: "54.90 €", isEssential: true },
    },
  },
  withdrawal_acknowledged: {
    ...order,
    blocks: ["withdrawn_items"],
    // The law asks for what was withdrawn, and for the date and the time.
    values: {
      order_number: { sample: 1001, isEssential: true },
      withdrawn_at: { sample: "2026-01-05T10:00:00Z", format: "datetime", isEssential: true },
      withdrawn_by: { sample: "Anna Sample" },
      return_instructions: {
        sample: "Send the items to 1 Sample Street, 75001 Paris.",
        isOptional: true,
        isEssential: true,
      },
    },
  },
  privacy_confirm: { group: "accounts", link: "confirm_url", values: {} },
  customer_sign_in: { group: "accounts", ...signIn },
  contact_message: {
    group: "operators",
    replyTo: "reply_to",
    values: {
      name: { sample: "Anna Sample" },
      reply_to: { sample: "anna@example.com" },
      message: { sample: "Hello,\nDo you deliver to Belgium?", isEssential: true },
    },
  },
  operator_alert: {
    group: "operators",
    values: {
      title: { sample: "An order waits for the supplier" },
      description: { sample: "Order 1001 was refused by the supplier.", isEssential: true },
    },
  },
  operator_password_reset: { group: "operators", link: "reset_url", values: {} },
  operator_invite: { group: "operators", link: "invite_url", values: {} },
} as const satisfies Readonly<Record<string, EmailModel>>;

/** An email of the core. */
export type CoreEmail = keyof typeof MODELS;
/** The name of an email. Those of the core are known; a module adds its own. */
export type EmailTemplate = CoreEmail | (string & {});

/** Every email of a store: those of the core, and those of its modules. */
export class EmailCatalog {
  readonly #sets: readonly EmailSet[];

  /** @param modules The emails of the modules, also of those that are turned off. */
  constructor(modules: readonly EmailSet[] = []) {
    this.#sets = [{ models: MODELS, words: EMAILS }, ...modules];
  }

  /** The names, in the order that the admin shows them. */
  get names(): string[] {
    return this.#sets.flatMap(({ models }) => Object.keys(models));
  }

  /** @param template An email. @returns What it needs. @throws {StoreError} If there is none. */
  model(template: EmailTemplate): EmailModel {
    return this.#setOf(template).models[template]!;
  }

  /** @param template An email. @returns Everything its text can show, by name. */
  values(template: EmailTemplate): Readonly<Record<string, EmailValue>> {
    return { ...SHARED_VALUES, ...this.model(template).values };
  }

  /**
   * Get the words of an email before an operator changes them.
   *
   * @param template The email.
   * @param locale The language; English is used for one that has no words.
   * @returns The words.
   */
  copy(template: EmailTemplate, locale: string): EmailCopy {
    return textsFor(this.#setOf(template).words, locale)[template]!;
  }

  /** @param template An email. @returns The emails that it is with. */
  #setOf(template: string): EmailSet {
    const set = this.#sets.find(({ models }) => Object.hasOwn(models, template));
    if (!set) throw notFound(`The store has no email ${template}`);
    return set;
  }
}
