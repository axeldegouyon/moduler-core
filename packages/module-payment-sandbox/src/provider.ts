import { ModuleProvider, Modules } from "@medusajs/framework/utils";
import { SandboxPaymentProvider } from "./service.js";

export { type SandboxPaymentOptions, SandboxPaymentProvider } from "./service.js";

export default ModuleProvider(Modules.PAYMENT, { services: [SandboxPaymentProvider] });
