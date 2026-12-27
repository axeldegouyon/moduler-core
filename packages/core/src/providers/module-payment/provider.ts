import type { IPaymentProvider } from "@medusajs/framework/types";
import { MedusaError } from "@medusajs/framework/utils";
import { SETTINGS_MODULE } from "../../modules/settings";
import type SettingsModuleService from "../../modules/settings/service";
import type { StoreState } from "../../modules/settings/service";
import type { ModuleRegistry } from "../../services/modules/module-registry";

type Cradle = Record<string, unknown> & { [SETTINGS_MODULE]: SettingsModuleService };

/** What a provider must be able to do. */
const REQUIRED = [
  "initiatePayment",
  "updatePayment",
  "deletePayment",
  "authorizePayment",
  "getPaymentStatus",
  "retrievePayment",
  "capturePayment",
  "cancelPayment",
  "refundPayment",
  "getWebhookActionAndData",
] as const satisfies readonly (keyof IPaymentProvider)[];

/** What only some providers can do, about the cards that customers keep. */
const OPTIONAL = [
  "retrieveAccountHolder",
  "createAccountHolder",
  "updateAccountHolder",
  "deleteAccountHolder",
  "listPaymentMethods",
  "savePaymentMethod",
  "deletePaymentMethod",
] as const satisfies readonly (keyof IPaymentProvider)[];

type Method = (typeof REQUIRED)[number] | (typeof OPTIONAL)[number];
type Methods = Partial<Record<Method, (input: unknown) => Promise<unknown>>>;

/**
 * Make the provider that Medusa registers for a payment module. Medusa registers it once, when it
 * starts; this one follows what the operators change in the account of the module. It also works
 * for a module that was turned off, so that its payments can still be refunded.
 *
 * @param registry The modules of the store.
 * @param name The name of the payment module.
 * @returns A class for the options of Medusa's payment module.
 */
export function paymentProviderClass(
  registry: ModuleRegistry,
  name: string,
): new (cradle: Cradle) => object {
  class ModulePaymentProvider {
    static readonly identifier = name;
    readonly #cradle: Cradle;
    #built: { state: StoreState; provider: Methods } | null = null;

    /** @param cradle The payment module's container, with access to the store's settings. */
    constructor(cradle: Cradle) {
      this.#cradle = cradle;
    }

    /** @returns The identifier that Medusa keeps with each payment. */
    getIdentifier(): string {
      return name;
    }

    /**
     * Get the provider of the account of now.
     *
     * @returns The provider.
     * @throws {MedusaError} If the account is not complete.
     */
    async provider(): Promise<Methods> {
      const state = await this.#cradle[SETTINGS_MODULE].current();
      if (this.#built?.state === state) return this.#built.provider;
      const { config } = registry.config(state);
      const adapter = registry.build("payment", name, { state, config });
      if (!adapter) {
        const message = `The account of the payment module "${name}" is not complete`;
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
      }
      const provider = adapter.createProvider(this.#cradle) as Methods;
      this.#built = { state, provider };
      return provider;
    }
  }
  const methods = ModulePaymentProvider.prototype as unknown as Methods;
  for (const method of [...REQUIRED, ...OPTIONAL]) {
    methods[method] = async function (this: ModulePaymentProvider, input: unknown) {
      const provider = await this.provider();
      // Medusa answers the same for a provider without the method.
      if (!provider[method]) return method === "listPaymentMethods" ? [] : {};
      return provider[method](input);
    } as (input: unknown) => Promise<unknown>;
  }
  return ModulePaymentProvider;
}
