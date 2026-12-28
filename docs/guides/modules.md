# Modules

A module connects a store to an outside service: payments, emails, campaigns, analytics, a CDN or a supplier. Each one is a folder of `local/modules/`, in the store. The admin turns it on and off.

A module is only the connector. When the service is a server that you host, such as Umami or Dittofeed, install that server yourself: Moduler neither starts it nor saves its data.

| Family | Modules of Moduler | How many at a time |
|---|---|---|
| Payment | `payment-stripe`, `payment-paypal` | Several |
| Emails | `email-smtp` | One |
| Marketing campaigns | `marketing-dittofeed` | One |
| Analytics and ads | `analytics-umami`, `analytics-meta`, `analytics-google-tag` | Several |
| Suppliers | None yet: [write yours](supplier-adapter.md) | Several |
| Page delivery (CDN) | `cdn-cloudflare`, `cdn-fastly`, `cdn-cloudfront` | One |

## Turn a module on

In the admin, **Configuration**, **Modules and themes**: choose **Set up**, then type in the settings and the keys of your account. **Apply**, at the bottom of the page, does everything that you chose. The store uses the module at once, without a deployment.

- A module that lacks something is saved, says what is missing, and is not used.
- The page shows the addresses that the service must call. Copy them to its website.
- Only owners open this page. The activity log keeps who changed what, without the values.
- **None** is always in the list. The store then works without this kind of service: what would need it does nothing, and nothing fails. It is the choice of a new store. For the payments, it is **Orders without payment**.

On the server, two commands do the same with the account that the module has:

```sh
./moduler activate -m email-smtp     # uses it; for the emails, the campaigns and the CDN, it replaces the other
./moduler deactivate -m email-smtp   # stops using it, and keeps it with its account
./moduler activate -m email-none     # uses no module for the emails
```

**Keys.** They are encrypted in the database with `MODULER_ENCRYPTION_KEY`, and never shown again. To change one, type the new one. An empty field keeps the one before.

`local/.env` keeps what the server needs before it can read the database: the database itself, Redis, the addresses and the security keys.

## Add, update or remove a module

A new store has no module. `./moduler setup --store` asks which ones you want, one family after the other, and downloads them from npm. Change them later with these commands. `-m` names a module and `-t` a theme, as often as you like:

```sh
./moduler list -m -t                             # what the store has, with the versions
./moduler add -m payment-paypal -m email-smtp    # installs them
./moduler update -m payment-paypal               # moves it to its last version
./moduler remove -m payment-paypal               # removes it
```

On Windows, outside of WSL, type `.\moduler` instead of `./moduler`.

On your computer, they also install what the modules need: start `npm run dev` again afterwards. On a server, they save the data, build the store and put it in service, once for everything that is named; if it does not start, the previous version comes back. An owner can do the same [from the admin](operations.md#modules-from-the-admin).

- **An update takes the last version that goes with your store.** When a later one needs a later Moduler, it says so: [update the store](operations.md#update) first.
- **An update never erases your changes.** A module that you changed is refused: keep your copy under another name, or delete the folder and add the module again.
- **A module that is turned on is not removed** from a server: turn it off first. Until you install it again, the store cannot refund the payments that were made with it.

### Delete its data

A removal asks whether the data goes too. By default it stays, for the day you install the package again. `--delete-data` answers yes without the question, and so does the box **Delete its data** in the admin.

| Of | What is deleted |
|---|---|
| A module | Its account with its keys, its variables in `local/.env`, and for an analytics tool the events that wait for it |
| A theme | The texts and the pictures of the shop that no other theme of the store shows, and its variables in `local/.env` |

The orders, the payments and the customers stay. Only a backup brings the rest back. When the data cannot be deleted, the package is removed all the same, and the command says that its data is still there.

A store whose images are [built by GitHub](operations.md#updates-from-github) removes a module with a commit, which keeps its data.

### From another author

Someone else's theme or module comes as a `.zip` file:

```sh
./moduler add -m ~/Downloads/module-email-post-1.2.0.zip
```

Or, in the admin, **Add from a file**, in **Configuration**, **Modules and themes**. The store checks the file, saves the data, builds, and comes back if the new version does not start, as for the others.

**Its code runs with all the rights of the store**, and neither npm nor Moduler checked who wrote it. Add only a file from someone you trust.

- To update it, add the file of its new version. An older one, or the same, is refused.
- It cannot have the name of a theme or a module of Moduler. The store asks npm for these names, so it installs nothing when npm does not answer.
- When it does not go with a new version of the store, the update of the store stops and says so: remove it and keep its data, update the store, then add its new version.

### Themes, modules and Git

There is no list to keep: the folders of `local/themes/` and `local/modules/` are what the store has, and the `package.json` of each one gives its version. npm knows the others.

What `./moduler add` installs is not in your repository: its folder has a `.gitignore` that leaves it out. So on another computer, run `./moduler add` again. A server keeps its themes and its modules when the store is updated, and in its nightly backup.

What you write is in the repository like the rest of your code. Delete the `.gitignore` of a downloaded folder to keep that one in Git too. A store whose [images are built by GitHub](operations.md#updates-from-github) needs it, because GitHub only has the repository.

`package-lock.json` changes when you add a module. Commit it or not: a computer without the module ignores its lines.

## Sandboxes

Each family has a sandbox, `module-<family>-sandbox`: a service that is not real, to develop a store without any account. `./moduler setup --store` offers them on your computer, and not on a server. No customer must meet it: the backend warns when a store in production uses one.

| Family | What its sandbox does |
|---|---|
| Email | Writes each email as a page, in `emails/` |
| Marketing | Remembers profiles and opt-outs until the backend stops, and writes the requests in `marketing.jsonl` |
| Analytics | Writes the events in `events.jsonl`, and those of the browser in `window.modulerSandbox` |
| Payment | Shows two buttons, one that pays and one that fails. One of its settings makes the bank refuse, or makes the customer contest the payment. It also pays affiliates, without any money |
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
  src/install.ts   prepares the database for it
  src/remove.ts    deletes its data
  .env.example     its variables, if the server needs some before it can read the database
```

The folder has the name of the family and of the module: `analytics-google-tag` for the analytics module `googleTag`. Nothing else has to list it. A module needs `server.ts`, `browser.ts`, or both, and always the two scripts.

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
  "peerDependencies": { "@moduler/config": "^1.0.0" }
}
```

The name of an imported file ends with `.ts` or `.tsx`, because the backend runs the modules as they are written.

### What it is

```ts
// local/modules/analytics-sample/src/index.ts
import { defineModule, z } from "@moduler/config";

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
| `saveCard` | For a payment that keeps cards: what to add to a payment to keep its card, in the provider's words |
| `payoutAccount` | For a payment that pays affiliates: `"email"` when they type an address, `"page"` when they open an account at the provider |
| `isSandbox` | It does nothing real |

### Its data

```ts
// local/modules/analytics-sample/src/install.ts
import { defineScript } from "@moduler/config";

export default defineScript(async ({ data, query }) => {
  await data.add();
  await query("create table if not exists sample_visit (id text primary key)");
});
```

```ts
// local/modules/analytics-sample/src/remove.ts
import { defineScript } from "@moduler/config";

export default defineScript(async ({ data, query }) => {
  await query("drop table if exists sample_visit");
  await data.remove();
});
```

- `data` is what Moduler keeps about the package. Most modules need nothing else: their scripts only call `data.add()` and `data.remove()`.
- `query(sql, values)` is for tables of your own, with a `?` for each value. Start their names with the one of your module.
- `install` runs at **each** deployment, so it must change nothing the second time. `remove` runs only when someone chose to delete the data.
- Each script is one transaction. If it fails, it changed nothing, and the deployment stops.

**Variables.** Most modules need none: the admin asks for the account, and encrypts the keys. For the others, `.env.example` lists them, and their names start with the ones of the family and the module: `ANALYTICS_SAMPLE_`. An installation adds to `local/.env` those that it misses, an update too, and never changes one that is there. The value `<random>` becomes a random secret. The module reads them in `process.env`.

### Email or marketing

A class that implements an interface of `@moduler/config`:

| Interface | Its work |
|---|---|
| `TransactionalMailer` | `send(message)`: one email, ready to leave, with its subject, its HTML, its text and its attachments. Throw when the service refuses it: Moduler tries again |
| `MarketingGateway` | Profiles, events, opt-outs and erasure. `listOptOuts` brings the refusals back to the store, and `erase` serves the privacy requests |

```ts
// local/modules/email-sample/src/server.ts
import { defineServer } from "@moduler/config";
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
import { loadScript, type TrackerFactory } from "@moduler/config/browser";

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

`server.ts` gives a `PaymentAdapter`: `createProvider` returns a payment provider on Medusa's `AbstractPaymentProvider`. The provider has the same `identifier` as the name of the module. `local/modules/payment-paypal` is an example.

The rest is for a service that has it. The store then offers the feature, whatever the provider:

| Part | What the store gains | In the definition |
|---|---|---|
| `disputes` | The payments that customers contest, in **Orders**, **Disputes**. Their messages come to the address of the payments, `/hooks/payment/<name>_<name>` | |
| `payouts` | Affiliates can be paid by it, once it is chosen in **Store settings**, **Affiliates**. Its messages come to `/hooks/moduler/payouts/<name>` | `payoutAccount` |
| `cards` | Subscriptions and one-click buy | `saveCard` |

`local/modules/payment-stripe` has the three. Amounts are in the unit of the currency, such as `10.5` euros or `1500` yen: `decimalsOf(currency)` of `@moduler/config` says how many decimals to send.

`browser.tsx` exports by default the component that the checkout shows. It loads only at the payment step, and receives `PaymentRendererProps`:

| Property | Use |
|---|---|
| `settings` | What `forBrowser` gives |
| `start()` | Checks what the customer must agree to and opens the payment. `null` means that something is missing: stop there |
| `finish()` | Places the order once the provider has accepted the payment |
| `fail()` | Tells the customer that the payment failed |
| `savesCard` | Whether the card is kept: say so to the provider |
| `payLabel` | The text of the button |
| `returnUrl` | Where a bank sends the customer back |

A payment with `cards` also exports `confirmPayment(settings, clientSecret)`: it shows what the bank asks when a saved card is charged, and says whether the customer confirmed.

A region uses every payment that is turned on, or those you choose in **Regions and languages**.

### CDN

`server.ts` gives a class that implements `ContentDeliveryNetwork`:

- `purge(pages)` receives `"all"`, or pages: `paths` such as `/fr`, and `prefixes` such as `/fr/produits/lampe`, for everything under them. When the CDN cannot forget by prefix, forget more, never less.
- `"all"` means the pages of `config.identity.domain`, not those of the other sites of the account.
- Throw `new CdnError(message, true)` when the CDN asks to wait: the store tries again, with the changes that came meanwhile. The message is logged, so put no secret in it.

Then add `infra/caddy/visitors/sample.caddy`, which says how Caddy knows the address of a visitor, and set `CDN=sample` in `local/.env`. Believe the header of the CDN only from its own networks, or anyone could choose their address.

A CDN that forgets pages by label, not by address, needs `pageLabels: { header, separator }` in its definition. The storefront then writes the labels of each page in this header, and `labelsToForget(pages)` of `@moduler/config` gives those to purge. `local/modules/cdn-fastly` is an example.

The CDN must respect the `Cache-Control` of the pages: those of one visitor are marked private.

## Prove it

Each family has a testkit, `@moduler/<family>-testkit`: the tests that every module of the family must pass. They run on your adapter and on something that stands for the service, without any account.

```ts
import { emailContract } from "@moduler/email-testkit";

describe("SampleMailer", () => {
  for (const { name, run } of emailContract(createHarness)) it(name, run);
});
```

| Testkit | Contract |
|---|---|
| `email-testkit` | `emailContract` |
| `marketing-testkit` | `marketingContract` |
| `analytics-testkit` | `sinkContract` for the server side, `trackerContract` for the browser side |
| `payment-testkit` | `paymentContract`, and `disputeContract` and `payoutContract` for a service that has them |
| `cdn-testkit` | `cdnContract` |
| `supplier-testkit` | `supplierContract` |

`createHarness` returns a new adapter and functions that say what the service received, or make it fail. The type of each harness, such as `EmailHarness`, describes them. The tests of the sandboxes are the shortest examples.

## Share it

```sh
./moduler pack local/modules/analytics-sample
```

It checks the folder, names everything that a store would refuse, and writes `module-analytics-sample-1.0.0.zip` in the current folder. A theme goes the same way. `package.json` needs:

| Field | Value |
|---|---|
| `name` | `module-<family>-<name>` or `theme-<name>`, with your own npm scope if you have one, such as `@you/module-analytics-sample` |
| `version` | A higher one each time you share it |
| `peerDependencies` | `@moduler/config`, with the versions of Moduler that it works with |
| `dependencies` | Versions of npm only, such as `^1.0.0`: no address and no Git repository |

`.env`, `node_modules/` and the hidden files stay out of the archive. The store ignores `scripts` and `devDependencies`. An archive has 10 MB and 2,000 files at most.
