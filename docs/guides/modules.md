# Modules

A module adds something to a store, and the store works without it. Each one is a folder of `local/modules/`, in the store. The admin turns it on and off.

**A feature** is a part of the store:

| Module | What it brings |
|---|---|
| `product-physical` | Products that are delivered: stock, shipping prices, suppliers, parcels, returns |
| `subscriptions` | Products delivered and charged again and again. Needs a payment that keeps cards, such as Stripe |
| `promotions` | Discounts, with a code or without one, and the codes given to one person |
| `reviews` | Reviews by the customers who bought the product |
| `affiliates` | The people who bring customers, their commissions and their payouts |
| `reporting` | What the products and the days earn, with the costs and the advertising |

A store needs at least one that brings a kind of product. Those modules are the family `product`, and `product-physical` is the only one yet.

**A service** connects the store to someone else's:

| Family | Modules of Moduler |
|---|---|
| Payment | `payment-stripe`, `payment-paypal` |
| Marketing campaigns | `marketing-dittofeed` |
| Analytics and ads | `analytics-umami`, `analytics-meta`, `analytics-google-tag` |
| Page delivery (CDN) | `cdn-cloudflare`, `cdn-fastly`, `cdn-cloudfront` |
| Suppliers | None yet: [write yours](supplier-adapter.md) |

Several modules of a family can be on at once. The [emails](emails.md#send-the-emails) need no module, and leave by one way at a time.

A module of a service is only the connector. When the service is a server that you host, such as Umami or Dittofeed, install that server yourself: Moduler neither starts it nor saves its data.

## Turn a module on

In the admin, **Configuration**, **Modules and themes**: choose **Turn on**, or **Set up** when it has settings or the keys of an account. **Apply**, at the bottom of the page, does everything that you chose. The store uses the module at once, without a deployment.

- A module that lacks something is saved, says what is missing, and is not used.
- The page shows the addresses that the service must call. Copy them to its website.
- Only owners open this page. The activity log keeps who changed what, without the values.
- Without any service of a family, what would need it does nothing, and nothing fails.
- A feature that is turned off keeps its data. Its pages answer that they do not exist, and its menus disappear.
- A feature with pages in the shop is refused while a page of yours has one of its addresses: change the address of that page first.

**Payments.** A new store has none, and its [checkout is closed](settings.md#no-checkout). **Orders without payment** places the orders at once, and nobody pays in the store: use it when you ask for the money another way, such as an invoice.

On the server, two commands do the same with the account that the module has:

```sh
./moduler activate -m reviews       # uses it
./moduler deactivate -m reviews     # stops using it, and keeps it with its data
./moduler activate -m payment-none  # uses no module of a family
```

**Keys.** They are encrypted in the database with `MODULER_ENCRYPTION_KEY`, and never shown again. To change one, type the new one. An empty field keeps the one before.

`local/.env` keeps what the server needs before it can read the database: the database itself, Redis, the addresses and the security keys.

## Add, update or remove a module

`./moduler setup --store` asks which ones you want, and downloads them from npm. Without an answer, a new store has `product-physical`. Change them later with these commands. `-m` names a module and `-t` a theme, as often as you like:

```sh
./moduler list -m -t                             # what the store has, with the versions
./moduler add -m payment-paypal -m reviews       # installs them
./moduler update -m payment-paypal               # moves it to its last version
./moduler remove -m payment-paypal               # removes it
```

On Windows, outside of WSL, type `.\moduler` instead of `./moduler`.

On your computer, they also install what the modules need: start `npm run dev` again afterwards. On a server, they save the data, build the store and put it in service, once for everything that is named; if it does not start, the previous version comes back. An owner can do the same [from the admin](operations.md#modules-from-the-admin).

- **An update takes the last version that goes with your store.** When a later one needs a later Moduler, it says so: [update the store](operations.md#update) first.
- **An update never erases your changes.** A module that you changed is refused: keep your copy under another name, or delete the folder and add the module again.
- **A module that is turned on is not removed** from a server: turn it off first. Until you install a payment again, the store cannot refund the payments that were made with it.

### Delete its data

A removal asks whether the data goes too. By default it stays, for the day you install the package again. `--delete-data` answers yes without the question, and so does the box **Delete its data** in the admin.

| Of | What is deleted |
|---|---|
| A feature | Its tables, such as the reviews or the stock, and its settings |
| A service | Its account with its keys, its variables in `local/.env`, and for an analytics tool the events that wait for it |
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

## Write a module

This part is about a service. [Write a feature](write-a-feature.md) is about the others.

```
local/modules/analytics-sample/
  package.json     its name, its version, and the versions of Moduler it works with
  src/index.ts     what it is, and what it asks an operator
  src/server.ts    what runs on the server
  src/browser.ts   what runs in the browser, for a payment or an analytics tool
  src/install.ts   prepares the database for it
  src/remove.ts    undoes it when the module goes, with its data or without
  .env.example     its variables, if the server needs some before it can read the database
  visitors.json    for a CDN: how the server finds the address of a visitor behind it
```

Everything about the service is in this folder: neither the core nor the template knows its name. It can also add screens to the admin and to the shop, [as a feature does](write-a-feature.md#its-screens).

The folder has the name of the family and of the module: `analytics-google-tag` for the analytics module `googleTag`. Nothing else has to list it. A module needs `server.ts`, `browser.ts`, or both, and always the two scripts.

```json
{
  "name": "analytics-sample",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts",
    "./server": "./src/server.ts",
    "./browser": "./src/browser.ts"
  },
  "peerDependencies": { "@moduler/sdk": "^1.0.0" }
}
```

A module imports one package of Moduler, `@moduler/sdk`, which has an entry for each part:

| Import | For |
|---|---|
| `@moduler/sdk` | `defineModule`, `defineScript`, the settings (`z`), the texts, the amounts. It works anywhere |
| `@moduler/sdk/service` | `server.ts` of a service: `defineServer`, and what a payment, a CDN, a tool or a supplier has to answer |
| `@moduler/sdk/feature` | `server.ts` of a [feature](write-a-feature.md): `defineFeature`, its tables, its routes, and what the core offers |
| `@moduler/sdk/browser` | `browser.ts` of a service: the trackers and the forms of the payments. It is small, without React |
| `@moduler/sdk/admin` | The pages of the admin and their components |
| `@moduler/sdk/storefront` | The pages of the shop and their components |
| `@moduler/sdk/email` | The words and the design of the emails |
| `@moduler/sdk/theme` | [Themes](themes.md) only |

The other packages, such as `@moduler/core` and `@moduler/contracts`, can change with any version. Do not import them.

The backend runs the modules as they are written, because Node.js reads TypeScript by leaving the types out. So `"type": "module"` is needed, the name of an imported file ends with `.ts` or `.tsx`, and what is more than a type, such as an `enum`, is refused.

### What it is

```ts
// local/modules/analytics-sample/src/index.ts
import { defineModule, z } from "@moduler/sdk";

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
| `keepsCards` | For a payment that can keep a card and charge it again. Its server part has `cards` |
| `payoutAccount` | For a payment that pays affiliates: `"email"` when they type an address, `"page"` when they open an account at the provider |
| `adChannel` | For a tool of a network that sells advertising: the name of this network in the reports and in the files of the spending, such as `google` |
| `pageLabels` | For a CDN that forgets pages by label |
| `dnsRecords` | The lines to add to the DNS of the store. The admin shows them |
| `isSandbox` | It does nothing real. The backend warns when a store in production uses it |

### Its data

```ts
// local/modules/analytics-sample/src/install.ts
import { defineScript } from "@moduler/sdk";

export default defineScript(async ({ data, query }) => {
  await data.add();
  await query("create table if not exists visit (id text primary key)");
});
```

```ts
// local/modules/analytics-sample/src/remove.ts
import { defineScript } from "@moduler/sdk";

export default defineScript(({ data }) => data.remove());
```

- `data` is what Moduler keeps about the package. Most modules need nothing else: their scripts only call `data.add()` and `data.remove()`.
- `query(sql, values)` is for tables of your own, with `$1`, `$2` for the values. They are created in a schema of the module, here `module_analytics_sample`: they never meet a table of the store, and `data.remove()` deletes all of them.
- `install` runs at **each** deployment, so it must change nothing the second time.
- `remove` runs when the module goes, whatever happens to its data. When the operator keeps it, `data.remove()` deletes nothing. A script that deletes something by itself looks at `keepsData` first: `defineScript(async ({ data, query, keepsData }) => …)`.
- Each script is one transaction. If it fails, it changed nothing, and the deployment stops.

A module may read the tables of the store, and link its own to them. It writes in its own only: what it changes in the store goes through [the services of the core](write-a-feature.md#its-server).

**Variables.** Most modules need none: the admin asks for the account, and encrypts the keys. For the others, `.env.example` lists them, and their names start with the ones of the family and the module: `ANALYTICS_SAMPLE_`. An installation adds to `local/.env` those that it misses, an update too, and never changes one that is there. The value `<random>` becomes a random secret. The module reads them in `process.env`.

### Email or marketing

A class that implements an interface of `@moduler/sdk/service`:

| Interface | Its work |
|---|---|
| `TransactionalMailer` | `send(message)`: one email, ready to leave, with its subject, its HTML, its text and its attachments. Throw when the service refuses it: Moduler tries again |
| `MarketingGateway` | Profiles, events, opt-outs and erasure. `listOptOuts` brings the refusals back to the store, and `erase` serves the privacy requests |

```ts
// local/modules/email-sample/src/server.ts
import { defineServer } from "@moduler/sdk/service";
import sample from "./index.ts";
import { SampleMailer } from "./mailer.ts";

export default defineServer(sample, ({ settings, secrets }) =>
  new SampleMailer(settings, secrets.apiKey!),
);
```

The function is called again when the store or the account changes. A marketing module can have a `setup()`, which the button **Create the campaigns** calls. The texts of the campaigns come with the module: `module-marketing-dittofeed` has them in `src/i18n/`.

Most email providers need no module: they accept [SMTP](emails.md#smtp).

### Analytics

**In the browser**, `browser.ts` exports by default a function that gives one or several `Tracker`:

```ts
// local/modules/analytics-sample/src/browser.ts
import { loadScript, type TrackerFactory } from "@moduler/sdk/browser";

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

`server.ts` gives a `PaymentAdapter`. The store decides what to do and when; the module only says it to the provider, and tells what the provider answers:

| Method | Its work |
|---|---|
| `open(request)` | Opens a payment. Its answer says what the customer does next: `{ kind: "form", data }` for the component of `browser.tsx`, or `{ kind: "page", url }` for a page of the provider |
| `read(ref)` | Says where a payment is |
| `capture(payment, key)` | Takes the money that is held |
| `refund(payment, amount, key)` | Gives money back |
| `cancel(payment, key)` | Closes a payment that nothing was taken for |
| `readWebhook(rawBody, headers)` | Checks the signature of a message, and says what it is about. `null` when the provider did not sign it |

| Status | Meaning |
|---|---|
| `WAITING` | The customer has not paid yet |
| `PENDING` | They did, and the bank still examines it. The store places no order |
| `HELD` | The money is set aside. The store places the order, then takes it |
| `PAID` | The store has the money |
| `REFUSED`, `CANCELLED` | It is over, and nothing was taken |

- Any call may come twice with the same key, after a cut: send the key to the provider, so that nobody pays twice.
- Throw a `PaymentRefusedError` when the provider refuses for good. Any other error is tried again.
- A message only wakes the store up: it reads the payment again. So a message that is late or out of order changes nothing.
- Amounts are in the unit of the currency, such as `10.5` euros or `1500` yen: `decimalsOf(currency)` of `@moduler/sdk` says how many decimals to send.

The messages of the provider come to `/hooks/payment/<name>`, those about disputes and refunds included. The rest is for a service that has it. The store then offers the feature, whatever the provider:

| Part | What the store gains | In the definition |
|---|---|---|
| A message `{ kind: "dispute" }`, and `disputeUrl` | The payments that customers contest, in **Orders**, **Disputes** | |
| A message `{ kind: "refund-failed" }` | An alert when the bank sends a refund back | |
| `payouts` | Affiliates can be paid by it, once it is chosen in **Store settings**, **Affiliates**. Its messages come to `/hooks/payouts/<name>` | `payoutAccount` |
| `cards` | Subscriptions and one-click buy | `keepsCards` |

`local/modules/payment-stripe` has all of them.

`browser.tsx` exports by default the component that the checkout shows. It loads only at the payment step, and receives `PaymentRendererProps`:

| Property | Use |
|---|---|
| `settings` | What `forBrowser` gives |
| `start()` | Checks what the customer must agree to, opens the payment, and gives the `data` of the server part. `null` means that something is missing, or that the customer goes to a page of the provider: stop there |
| `finish()` | Places the order once the provider has accepted the payment |
| `fail()` | Tells the customer that the payment failed |
| `savesCard` | Whether the card is kept: say so to the provider |
| `payLabel` | The text of the button |
| `returnUrl` | Where a bank sends the customer back |

A payment with `cards` also exports `confirmPayment(settings, data)`: it shows what the bank asks when a saved card is charged, and says whether the customer confirmed. One that sends the customer to a page of its own needs no `browser.tsx`.

A region uses every payment that is turned on, or those you choose in **Regions and languages**.

### CDN

`server.ts` gives a class that implements `ContentDeliveryNetwork`:

- `purge(pages)` receives `"all"`, or pages: `paths` such as `/fr`, and `prefixes` such as `/fr/produits/lampe`, for everything under them. When the CDN cannot forget by prefix, forget more, never less.
- `"all"` means the pages of `config.identity.domain`, not those of the other sites of the account.
- Throw `new CdnError(message, true)` when the CDN asks to wait: the store tries again, with the changes that came meanwhile. The message is logged, so put no secret in it.

Behind a CDN, every visitor comes from the same addresses. `visitors.json` says how to find theirs, and the server follows it as soon as the module is installed:

```json
{
  "source": "https://sample.example.com/ips",
  "header": "Sample-Connecting-IP",
  "networks": ["192.0.2.0/24", "2001:db8::/32"]
}
```

`networks` are those of the CDN: the header is believed from there only, or anyone could choose their address. Without a `header`, the address is the last one of `X-Forwarded-For` that is not of the CDN. Add the file to the `exports` of `package.json`. `source` is for people: check this page now and then, and share a new version when the networks change.

A CDN that forgets pages by label, not by address, needs `pageLabels: { header, separator }` in its definition. The storefront then writes the labels of each page in this header, and `labelsToForget(pages)` of `@moduler/sdk/service` gives those to purge. `local/modules/cdn-fastly` is an example.

The CDN must respect the `Cache-Control` of the pages: those of one visitor are marked private.

## Prove it

The folder [`tests/contracts/`](../../tests/contracts/index.ts) of Moduler has what every module of a family must do, as a list of tests. They run on your adapter and on something that stands for the service, without any account. This folder is not on npm: clone Moduler Core, put your module in `packages/`, and add its test next to it.

```ts
import { marketingContract } from "@moduler/tests/contracts";

describe("SampleMarketing", () => {
  for (const { name, run } of marketingContract(createHarness)) it(name, run);
});
```

| Contract | For |
|---|---|
| `marketingContract` | Campaigns |
| `sinkContract`, `trackerContract` | Analytics: the server side, the browser side |
| `paymentContract` | Payments, with `cardContract`, `disputeContract` and `payoutContract` for a service that has them |
| `cdnContract` | CDN |
| `supplierContract` | Suppliers |

`createHarness` returns a new adapter and functions that say what the service received, or make it fail. The type of each harness, such as `MarketingHarness`, describes them. The tests of the modules of Moduler are the examples.

To try a module in a whole store, `TestStore` of `@moduler/tests/support` opens one with sample products, on a database of its own that the PostgreSQL server of `TEST_DATABASE_URL` holds. The tests of the limits and of the cache need the Redis of `TEST_REDIS_URL` (`redis://localhost:6379` by default): without it, the store limits nobody, and they fail. `store.shopper` buys like a customer, and `tests/store/` has the examples.

## Share it

```sh
./moduler pack local/modules/analytics-sample
```

It checks the folder, names everything that a store would refuse, and writes `module-analytics-sample-1.0.0.zip` in the current folder. A theme goes the same way. `package.json` needs:

| Field | Value |
|---|---|
| `name` | `module-<family>-<name>` for a service, `module-<name>` for a feature, or `theme-<name>`, with your own npm scope if you have one, such as `@you/module-analytics-sample` |
| `version` | A higher one each time you share it |
| `peerDependencies` | `@moduler/sdk`, with the versions of Moduler that it works with |
| `dependencies` | Versions of npm only, such as `^1.0.0`: no address and no Git repository |

`.env`, `node_modules/` and the hidden files stay out of the archive. The store ignores `scripts` and `devDependencies`. An archive has 10 MB and 2,000 files at most.
