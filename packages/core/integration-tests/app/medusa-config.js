const { defineConfig } = require("@medusajs/framework/utils");
const { defineModule, defineServer, z } = require("@moduler/config");
const { default: emailSandbox } = require("@moduler/module-email-sandbox");
const { default: createMailer } = require("@moduler/module-email-sandbox/server");
const { default: paypal } = require("@moduler/module-payment-paypal");
const { default: createPayPal } = require("@moduler/module-payment-paypal/server");
const { default: paymentSandbox } = require("@moduler/module-payment-sandbox");
const { default: createPaymentSandbox } = require("@moduler/module-payment-sandbox/server");
const { default: stripe } = require("@moduler/module-payment-stripe");
const { default: createStripe } = require("@moduler/module-payment-stripe/server");
const { default: supplierSandbox } = require("@moduler/module-supplier-sandbox");
const { SandboxSupplierAdapter } = require("@moduler/module-supplier-sandbox/server");
const { modulerMedusaConfig } = require("@moduler/core/config/medusa");
const { FakeStripeProvider } = require("./fake-stripe");

const { DB_HOST, DB_PORT = "5432", DB_USERNAME, DB_PASSWORD, DB_TEMP_NAME } = process.env;
process.env.DATABASE_URL = `postgres://${DB_USERNAME}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_TEMP_NAME}`;

/** Shared with the tests, which move its clock and make it fail. */
globalThis.sandboxClock ??= { now: new Date() };
globalThis.sandbox ??= new SandboxSupplierAdapter({
  callbackSecret: "sandbox-callback-secret",
  catalog: [
    { supplierSku: "S-MUG", unitCost: { amount: 4, currencyCode: "eur" }, stock: 50 },
    { supplierSku: "S-BOWL", unitCost: { amount: 6, currencyCode: "eur" }, stock: 20 },
  ],
  now: () => globalThis.sandboxClock.now,
});

globalThis.secondSandbox ??= new SandboxSupplierAdapter({
  callbackSecret: "second-callback-secret",
  catalog: [
    { supplierSku: "2-MUG", unitCost: { amount: 5, currencyCode: "eur" }, stock: 7 },
    { supplierSku: "2-BOWL", unitCost: { amount: 7, currencyCode: "eur" }, stock: 8 },
  ],
  now: () => globalThis.sandboxClock.now,
});

/** A supplier with a key, to change the supplier of a store. */
const second = defineModule({
  family: "supplier",
  name: "second",
  title: "Second",
  settings: z.strictObject({}),
  secrets: ["apiKey"],
});

/** What a module does when it comes, and when it goes with its data. */
const scriptsOf = (name) => ({
  install: require(`${name}/install`).default,
  remove: require(`${name}/remove`).default,
});

const config = modulerMedusaConfig({
  themes: require("./themes"),
  modules: [
    { definition: supplierSandbox, create: () => globalThis.sandbox },
    { definition: second, create: defineServer(second, () => globalThis.secondSandbox) },
    {
      definition: emailSandbox,
      create: createMailer,
      ...scriptsOf("@moduler/module-email-sandbox"),
    },
    {
      definition: paypal,
      create: createPayPal,
      ...scriptsOf("@moduler/module-payment-paypal"),
    },
    {
      definition: paymentSandbox,
      create: createPaymentSandbox,
      ...scriptsOf("@moduler/module-payment-sandbox"),
    },
    {
      definition: stripe,
      // Its payments stay on this computer; the disputes and the payouts are the real ones.
      create: (context) => ({
        ...createStripe(context),
        createProvider: (cradle) => new FakeStripeProvider(cradle),
      }),
    },
  ],
  env: {
    ...process.env,
    LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? "error",
    DISABLE_ADMIN: "true",
  },
});
// Only for the limits of the requests: the tests run side by side, and would share the rest.
config.projectConfig.redisUrl = process.env.LIMITS_REDIS_URL;
module.exports = defineConfig(config);
