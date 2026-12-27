# Connect another service

An integration connects a store to an email, marketing, analytics or payment service, or to a CDN. Each one is a package, and a store installs only those it wants.

| Family | Packages of Moduler | Variable that chooses |
|---|---|---|
| Email | `module-email-smtp` | `STORE_EMAIL_ADAPTER_KEY` |
| Marketing | `module-marketing-dittofeed` | `STORE_MARKETING_ADAPTER_KEY` |
| Analytics and advertising | `module-analytics-umami`, `module-analytics-meta`, `module-analytics-google-tag` | `STORE_ANALYTICS_ADAPTER_KEYS`, one or several |
| Payment | `module-payment-paypal`. Stripe is built in | `STORE_PAYMENTS_PROVIDERS`, in the order customers see |
| CDN | `module-cdn-cloudflare`, `module-cdn-fastly`, `module-cdn-cloudfront` | `STORE_CDN_ADAPTER_KEY` |

Suppliers have [their own guide](supplier-adapter.md).

## The parts of an integration

| Part | Package entry | Listed in |
|---|---|---|
| Definition: name, settings, secrets, consent, addresses | `.` | `store/integrations.ts` |
| Server side: sends the emails, the events or takes the payments | `./server` | `apps/backend/src/integrations.ts` |
| Browser side of an analytics tool | `./browser` | `apps/storefront/src/lib/trackers.ts` |
| Browser side of a payment provider | `./browser` | `apps/storefront/src/lib/payments.ts` |
| Server side of a CDN | `./server` | `apps/storefront/src/lib/cdns.ts` |

## Sandboxes

Each family has a sandbox, `module-<family>-sandbox`: a service that is not real, to develop a store without any account. Name it in `.env` with `sandbox`. No customer must meet it: the backend warns when a store in production uses one.

| Family | What its sandbox does |
|---|---|
| Email | Writes each email as a page, in `emails/` |
| Marketing | Remembers profiles and opt-outs until the backend stops, and writes the requests in `marketing.jsonl` |
| Analytics | Writes the events in `events.jsonl`, and those of the browser in `window.modulerSandbox` |
| Payment | Shows two buttons, one that pays and one that fails. With `STORE_PAYMENTS_SANDBOX_ANSWER=decline`, the bank refuses |
| CDN | Writes what the store asks to forget in `cdn.jsonl` |
| Supplier | Answers like a supplier: see [its guide](supplier-adapter.md) |

The files are in `.sandbox/`, in the folder of the backend or of the storefront. Git ignores them.

## Add or remove an integration

To remove an integration, delete its lines from these files and its packages from the `package.json` files. To add yours, write its parts in the store, or in a package of your own.

## 1. The definition

```ts
// store/sample.ts
import { defineIntegration, z } from "@modulerjs/config";

export const sample = defineIntegration({
  family: "analytics",
  name: "sample",
  settings: z.strictObject({ site: z.string() }),
  secrets: () => ["SAMPLE_KEY"],
  purposes: () => ["ANALYTICS"],
  receivesEvents: true,
  origins: () => ({
    script: ["https://sample.example.com"],
    connect: ["https://sample.example.com"],
  }),
  forBrowser: ({ site }) => ({ site }),
});
```

| Key | Use |
|---|---|
| `settings` | What the store says about its account. Each one is a variable of `.env`, such as `STORE_ANALYTICS_SAMPLE_SITE` |
| `secrets` | The names of the variables that hold its secrets. The backend does not start without them; without those of a CDN, the storefront is not healthy and the deployment fails |
| `purposes` | The consent it needs. Visitors are asked only for what the tools in use need, and see no banner when they need nothing |
| `receivesEvents` | The tool has a server side that receives the store's events |
| `origins` | The addresses its script uses. The browser blocks every other one |
| `forBrowser` | The settings that the browser may see. Put no secret there |

Add it to the list of `store/integrations.ts`, then name it in `.env`:

```sh
STORE_ANALYTICS_ADAPTER_KEYS=umami,sample
STORE_ANALYTICS_SAMPLE_SITE=abc
```

Add its variables to `.env.example` and `infra/settings.yaml`: `npx @modulerjs/store-testkit` starts by naming those that are missing. Add its secrets to `.env`, to `.env.example` without their value, and to `x-backend` in `compose.yaml`, or to `storefront` for a CDN.

## 2. Email or marketing

A class that implements an interface of `@modulerjs/config`:

| Interface | Its work |
|---|---|
| `TransactionalMailer` | `send(message)`: one email, ready to leave, with its subject, its HTML, its text and its attachments. Throw when the service refuses it: Moduler tries again |
| `MarketingGateway` | Profiles, events, opt-outs and erasure. `listOptOuts` brings the refusals back to the store, and `erase` serves the privacy requests |

```ts
// apps/backend/src/integrations.ts
email: { sample: ({ config, env }) => new SampleMailer(settingsOf(config, sample), env.SAMPLE_KEY!) },
```

A marketing tool can have a `setup()`, which `npm run campaigns` calls. The values each campaign receives are in `packages/languages/src/languages/en/emails.ts`.

Most email providers need no integration: they accept [SMTP](emails.md#smtp).

## 3. Analytics

**In the browser**, a function that gives one or several `Tracker`:

```ts
// apps/storefront/src/lib/trackers.ts
import { loadScript, type TrackerFactory } from "@modulerjs/config/browser";

const sampleTrackers: TrackerFactory<{ site: string }> = ({ site }) => [
  {
    purposes: ["analytics"],
    start: () => void loadScript(`https://sample.example.com/${site}.js`),
    track: (event) => window.sample?.(event.name, event.properties),
  },
];

export const trackers: Trackers = { umami: umamiTrackers, sample: sampleTrackers };
```

`purposes` lists the choices that let it start; one of them is enough. Leave it empty only for a tool that stores nothing on the device and recognizes nobody.

**On the server**, an `EventSink` receives the events with retries, for a definition with `receivesEvents: true`:

```ts
// apps/backend/src/integrations.ts
analytics: { sample: ({ config, env }) => new SampleSink(settingsOf(config, sample), env.SAMPLE_KEY!) },
```

Its `purpose` is the consent it needs: Moduler does not send it the events of the others. When both sides receive an event, they get the same `eventId`: send it to the tool, so that it counts one.

Describe the tool in the cookie policy, and raise its `version`.

## 4. Payment

1. Install the provider's Medusa package, or write one on Medusa's `AbstractPaymentProvider`; `packages/module-payment-paypal` is an example. Then declare it. Its provider must have the same `identifier` as the integration's name:

```ts
// apps/backend/src/integrations.ts
payments: {
  sample: ({ config, env }) => ({
    resolve: "medusa-payment-sample",
    options: { ...settingsOf(config, sample), apiKey: env.SAMPLE_KEY },
  }),
},
```

2. Write the component that the checkout shows, and list it in `apps/storefront/src/lib/payments.ts` with `lazy`, so that the provider's script loads only at the payment step. It receives `PaymentRendererProps`:

| Property | Use |
|---|---|
| `settings` | What `forBrowser` gives |
| `start()` | Checks what the customer must agree to and opens the payment. `null` means that something is missing: stop there |
| `finish()` | Places the order once the provider has accepted the payment |
| `fail()` | Tells the customer that the payment failed |
| `returnUrl` | Where a bank sends the customer back |

3. List it in the regions that use it, and run `npm run configure`:

```ts
paymentProviders: ["stripe", "sample"],
```

Orders, refunds and events do not change.

## 5. CDN

A class that implements `ContentDeliveryNetwork` of `@modulerjs/config`:

```ts
// apps/storefront/src/lib/cdns.ts
export const cdns: CdnAdapters = {
  sample: ({ config, env }) => new SampleCdn(settingsOf(config, sample), env.SAMPLE_KEY!),
};
```

- `purge(pages)` receives `"all"`, or pages: `paths` such as `/en`, and `prefixes` such as `/en/products/lamp`, for everything under them. When the CDN cannot forget by prefix, forget more, never less.
- `"all"` means the pages of `config.identity.domain`, not those of the other sites of the account.
- Throw `new CdnError(message, true)` when the CDN asks to wait: the store tries again, with the changes that came meanwhile. The message is logged, so put no secret in it.

Then add `infra/caddy/visitors/sample.caddy`, which says how Caddy knows the address of a visitor. Believe the header of the CDN only from its own networks, or anyone could choose their address.

A CDN that forgets pages by label, not by address, needs `pageLabels: { header, separator }` in its definition. The storefront then writes the labels of each page in this header, and `labelsToForget(pages)` of `@modulerjs/config` gives those to purge. `module-cdn-fastly` is an example.

The CDN must respect the `Cache-Control` of the pages: those of one visitor are marked private.

## 6. Prove it

Each family has a testkit, `@modulerjs/<family>-testkit`: the tests that every integration of the family must pass. They run on your adapter and on something that stands for the service, without any account.

```ts
import { emailContract } from "@modulerjs/email-testkit";

describe("SampleMailer", () => {
  for (const { name, run } of emailContract(createHarness)) it(name, run);
});
```

| Testkit | Contract |
|---|---|
| `email-testkit` | `emailContract` |
| `marketing-testkit` | `marketingContract` |
| `analytics-testkit` | `sinkContract` for the server side, `trackerContract` for the browser side |
| `payment-testkit` | `paymentContract` |
| `cdn-testkit` | `cdnContract` |
| `supplier-testkit` | `supplierContract` |

`createHarness` returns a new adapter and functions that say what the service received, or make it fail. The type of each harness, such as `EmailHarness`, describes them. The tests of the sandboxes are the shortest examples.
