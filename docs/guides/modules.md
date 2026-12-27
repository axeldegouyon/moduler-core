# Modules

A module connects a store to an outside service: payments, emails, campaigns, analytics, a CDN or a supplier. Each one is a folder of `local/modules/`, in the store. The admin turns it on and off.

| Family | Modules of Moduler | How many at a time |
|---|---|---|
| Payment | `payment-stripe`, `payment-paypal` | Several |
| Emails | `email-smtp` | One |
| Marketing campaigns | `marketing-dittofeed` | One |
| Analytics and ads | `analytics-umami`, `analytics-meta`, `analytics-google-tag` | Several |
| Suppliers | None yet: [write yours](supplier-adapter.md) | Several |
| Page delivery (CDN) | `cdn-cloudflare`, `cdn-fastly`, `cdn-cloudfront` | One |

## Turn a module on

In the admin, **Configuration**, **Modules**: choose **Set up**, then type in the settings and the keys of your account. The store uses the module at once, without a deployment.

- A module that lacks something is saved, says what is missing, and is not used.
- The page shows the addresses that the service must call. Copy them to its website.
- Only owners open this page. The activity log keeps who changed what, without the values.

**Keys.** They are encrypted in the database with `MODULER_ENCRYPTION_KEY`, and never shown again. To change one, type the new one. An empty field keeps the one before.

`.env` keeps what the server needs before it can read the database: the database itself, Redis, the addresses and the security keys.

## Add, update or remove a module

A new store has no module. `npm run setup`, on your computer, and `npm run deploy`, on a server, ask which ones you want and download them from npm. Change them later with these commands, one or several at a time:

```sh
npm run list                                         # what the store has, with the versions
npm run add module-payment-paypal module-email-smtp  # installs them
npm run update module-payment-paypal                 # moves it to its last version
npm run remove module-payment-paypal                 # removes it
```

On your computer, they also install what the modules need: start `npm run dev` again afterwards. On a server, they save the data, build the store and put it in service, once for all the names; if it does not start, the previous version comes back. An owner can do the same [from the admin](operations.md#modules-from-the-admin). Themes follow the same commands: `npm run add theme-linen`.

- **An update takes the last version that goes with your store.** When a later one needs a later Moduler, it says so: [update the store](operations.md#update) first.
- **An update never erases your changes.** A module that you changed is refused: keep your copy under another name, or delete the folder and add the module again.
- **A module that is turned on is not removed** from a server: turn it off first. Its settings stay in the database, for the day you install it again. Until then, the store cannot refund the payments that were made with it.

### Themes, modules and Git

There is no list to keep: the folders of `local/themes/` and `local/modules/` are what the store has, and the `package.json` of each one gives its version. npm knows the others.

What comes from npm is not in your repository: its folder has a `.gitignore` that leaves it out. So on another computer, run `npm run add` again. A server keeps its themes and its modules when the store is updated, and in its nightly backup.

What you write is in the repository like the rest of your code. Delete the `.gitignore` of a downloaded folder to keep that one in Git too. A store whose [images are built by GitHub](operations.md#updates-from-github) needs it, because GitHub only has the repository.

`package-lock.json` changes when you add a module. Commit it or not: a computer without the module ignores its lines.

## Sandboxes

Each family has a sandbox, `module-<family>-sandbox`: a service that is not real, to develop a store without any account. `npm run setup` offers them, and `npm run deploy` does not. No customer must meet it: the backend warns when a store in production uses one.

| Family | What its sandbox does |
|---|---|
| Email | Writes each email as a page, in `emails/` |
| Marketing | Remembers profiles and opt-outs until the backend stops, and writes the requests in `marketing.jsonl` |
| Analytics | Writes the events in `events.jsonl`, and those of the browser in `window.modulerSandbox` |
| Payment | Shows two buttons, one that pays and one that fails. One of its settings makes the bank refuse |
| CDN | Writes what the store asks to forget in `cdn.jsonl` |
| Supplier | Answers like a supplier: see [its guide](supplier-adapter.md) |

The files are in `.sandbox/`, in the folder of the backend or of the storefront. Git ignores them.

## Write a module

```
local/modules/analytics-sample/
  package.json     its name, its version, and the versions of Moduler it works with
  src/index.ts     what it is, and what it asks an operator
  src/server.ts    what runs on the server
  src/browser.ts   what runs in the browser, for a payment or an analytics tool
```

The folder has the name of the family and of the module: `analytics-google-tag` for the analytics module `googleTag`. Nothing else has to list it. A module needs `server.ts`, `browser.ts`, or both.

```json
{
  "name": "analytics-sample",
  "version": "1.0.0",
  "private": true,
  "exports": {
    ".": "./src/index.ts",
    "./server": "./src/server.ts",
    "./browser": "./src/browser.ts"
  },
  "peerDependencies": { "@modulerjs/config": "^1.0.0" }
}
```

The name of an imported file ends with `.ts` or `.tsx`, because the backend runs the modules as they are written.

### What it is

```ts
// local/modules/analytics-sample/src/index.ts
import { defineModule, z } from "@modulerjs/config";

export default defineModule({
  family: "analytics",
  name: "sample",
  title: "Sample",
  settings: z.strictObject({ site: z.string().min(1) }),
  secrets: ["apiKey"],
  purposes: () => ["ANALYTICS"],
  origins: () => ({
    script: ["https://sample.example.com"],
    connect: ["https://sample.example.com"],
  }),
  forBrowser: ({ site }) => ({ site }),
});
```

| Key | Use |
|---|---|
| `settings` | What the admin asks about the account. The form comes from it |
| `secrets`, `optionalSecrets` | The keys of the account, encrypted. The module is not used without the first ones |
| `purposes` | The consent it needs. Visitors are asked only for what the modules in use need, and see no banner when they need nothing |
| `origins` | The addresses its script uses. The browser blocks every other one |
| `forBrowser` | The settings that everybody may see. Put no secret there |
| `methods` | For a payment: what customers know it by, such as "Visa" |
| `isSandbox` | It does nothing real |

### Email or marketing

A class that implements an interface of `@modulerjs/config`:

| Interface | Its work |
|---|---|
| `TransactionalMailer` | `send(message)`: one email, ready to leave, with its subject, its HTML, its text and its attachments. Throw when the service refuses it: Moduler tries again |
| `MarketingGateway` | Profiles, events, opt-outs and erasure. `listOptOuts` brings the refusals back to the store, and `erase` serves the privacy requests |

```ts
// local/modules/email-sample/src/server.ts
import { defineServer } from "@modulerjs/config";
import sample from "./index.ts";
import { SampleMailer } from "./mailer.ts";

export default defineServer(sample, ({ settings, secrets }) =>
  new SampleMailer(settings, secrets.apiKey!),
);
```

The function is called again when the store or the account changes. A marketing module can have a `setup()`, which the button **Create the campaigns** calls. The values each campaign receives are in `packages/languages/src/languages/en/emails.ts`.

Most email providers need no module of their own: they accept [SMTP](emails.md#smtp).

### Analytics

**In the browser**, `browser.ts` exports by default a function that gives one or several `Tracker`:

```ts
// local/modules/analytics-sample/src/browser.ts
import { loadScript, type TrackerFactory } from "@modulerjs/config/browser";

const sampleTrackers: TrackerFactory<{ site: string }> = ({ site }) => [
  {
    purposes: ["analytics"],
    start: () => void loadScript(`https://sample.example.com/${site}.js`),
    track: (event) => window.sample?.(event.name, event.properties),
  },
];
export default sampleTrackers;
```

`purposes` lists the choices that let it start; one of them is enough. Leave it empty only for a tool that stores nothing on the device and recognizes nobody.

**On the server**, `server.ts` gives an `EventSink`, which receives the events with retries. Its `purpose` is the consent it needs: Moduler does not send it the events of the others. When both sides receive an event, they get the same `eventId`: send it to the tool, so that it counts one.

Describe the tool in the cookie policy.

### Payment

`server.ts` gives a `PaymentAdapter`: `createProvider` returns a payment provider on Medusa's `AbstractPaymentProvider`, and `disputes` and `payouts` are for a service that has them. The provider has the same `identifier` as the name of the module. `local/modules/payment-paypal` is an example.

`browser.tsx` exports by default the component that the checkout shows. It loads only at the payment step, and receives `PaymentRendererProps`:

| Property | Use |
|---|---|
| `settings` | What `forBrowser` gives |
| `start()` | Checks what the customer must agree to and opens the payment. `null` means that something is missing: stop there |
| `finish()` | Places the order once the provider has accepted the payment |
| `fail()` | Tells the customer that the payment failed |
| `returnUrl` | Where a bank sends the customer back |

A region uses every payment that is turned on, or those you choose in **Regions and theme**.

### CDN

`server.ts` gives a class that implements `ContentDeliveryNetwork`:

- `purge(pages)` receives `"all"`, or pages: `paths` such as `/en`, and `prefixes` such as `/en/products/lamp`, for everything under them. When the CDN cannot forget by prefix, forget more, never less.
- `"all"` means the pages of `config.identity.domain`, not those of the other sites of the account.
- Throw `new CdnError(message, true)` when the CDN asks to wait: the store tries again, with the changes that came meanwhile. The message is logged, so put no secret in it.

Then add `infra/caddy/visitors/sample.caddy`, which says how Caddy knows the address of a visitor, and set `CDN=sample` in `.env`. Believe the header of the CDN only from its own networks, or anyone could choose their address.

A CDN that forgets pages by label, not by address, needs `pageLabels: { header, separator }` in its definition. The storefront then writes the labels of each page in this header, and `labelsToForget(pages)` of `@modulerjs/config` gives those to purge. `local/modules/cdn-fastly` is an example.

The CDN must respect the `Cache-Control` of the pages: those of one visitor are marked private.

## Prove it

Each family has a testkit, `@modulerjs/<family>-testkit`: the tests that every module of the family must pass. They run on your adapter and on something that stands for the service, without any account.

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
