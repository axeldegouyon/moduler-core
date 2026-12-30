# Open a store

You get a store that takes a test order on your computer, then replace what is specific to your brand.

## Before you start

You need Node.js 22.23.4 or later, Docker, and a repository of your own: open `moduler` on GitHub and choose **Use this template**.

## 1. Run the store

```sh
npm ci
./moduler setup --store   # asks a few questions, writes local/.env, and downloads a theme and the modules you choose, `product-physical` at least
npm run services          # starts PostgreSQL and Redis in Docker
npm run setup             # the database, what a new store starts with, and your account
npm run dev
```

The storefront is on <http://localhost:3000> and the admin on <http://localhost:9000/app>.

To place a first order, open **Configuration** in the admin:

1. **Modules and themes**, **Payment**: turn on **Orders without payment**. Orders are then placed without money.
2. The same page, **Emails**: turn on **Development: files**. The emails of the store are then pages in `apps/core/.sandbox/emails`, and nothing leaves.
3. **Store settings**, **Checkout**: turn **No checkout** off.

You need a product too: create one, [import a file](import-export.md), or add the [sample products](#test-the-store) of Moduler.

`npm run setup` asks for your email and a password when the store has no owner. The first time you sign in, the admin asks for a second factor, an app on your phone that gives codes, and stays closed without one. Keep the recovery codes that it shows.

### Commands on your computer

| Command | What it does |
|---|---|
| `npm run services` | Starts PostgreSQL and Redis, in Docker |
| `npm run setup` | Prepares the database, and creates the owner when there is none. Run it again after an update: it keeps what is there |
| `npm run dev` | Starts the store from its code, and follows each change |
| `npm start` | Builds the store, then starts it as on a server. Each build deletes the pictures uploaded during the one before: add yours with `npm run dev` |
| `npm stop` | Stops the store, PostgreSQL and Redis, from any terminal. The data stays. **Ctrl+C** only stops the store |
| `npm restart` | `npm stop`, `npm run services`, then `npm start` |

You can no longer sign in? This creates another owner:

```sh
MODULER_OPERATOR_EMAIL=you@example.com MODULER_OPERATOR_PASSWORD="at least 12 characters" npm run setup
```

A server only uses [`./moduler`](operations.md#commands).

## 2. Make it yours

Everything is in the admin, and shows in the store at once:

| What | Where |
|---|---|
| Name, company, buttons of the products, prices in several currencies, returns, delays | **Configuration**, **Store settings** |
| Who ships the orders, and the shipping prices | **Configuration**, **Shipping and suppliers**. See [Ship the orders](supplier-adapter.md) |
| Regions with their currency and VAT, languages | **Configuration**, **Regions and languages** |
| Theme, features such as the reviews or the promotions, payments, emails, analytics and the other services | **Configuration**, **Modules and themes**. See [Modules](modules.md) |
| Legal pages, articles, texts of the home page and of the product page, pictures | **Content**. See [Pages, articles and pictures](pages.md) |
| Products, categories, bundles, prices, safety information | **Products**, or [import a file](import-export.md) |

Only the design is code: colours, fonts, header, layouts. See [Themes](themes.md).

[Change the settings](settings.md) says where each setting is, and why.

The backend and the storefront refuse to start when a secret of `local/.env` is missing, and name it.

Redis holds what waits to be done, and keeps the answers about the catalog. A server needs it. On your computer, empty `REDIS_URL` in `local/.env` to work without it: nothing then limits the requests of a visitor.

**Before you open**, publish the legal pages. A new store has drafts of them with a sample text: complete them, and have them checked by counsel. **Pages and articles** says which ones are missing.

### Test the store

The tests are in Moduler Core, and add nothing to your store. Clone [moduler-core](https://github.com/axeldegouyon/moduler-core) next to it, then, there:

```sh
npm ci && npm run build
npm run browser -w tests -- ../my-store samples   # optional: sample products in your development store, if it is empty
npm run browser -w tests -- ../my-store           # tests the store, in a browser
```

The last command needs the six features of Moduler in the store. It builds the store, starts it on ports 3100 and 9100 with sample products, and tests it: a purchase, a withdrawal, every page of the admin, accessibility, speed. It uses a database of its own on the PostgreSQL server of the store, the database 15 of its Redis, and none of the outside services. It refuses a Redis that has something else there. At the end it deletes its data and the pages it built, so nothing of the test reaches your store. When a test fails, it says where the logs are.

### Sell by subscription

1. Install [the module](modules.md#add-update-or-remove-a-module) `subscriptions`, then turn it on in the admin. It needs a [payment](#3-take-real-payments) that keeps the customer's card, such as Stripe.
2. On the page of a product in the admin, give its **Intervals in days**, such as `14, 30, 45`. Each product has its own, and each interval must be longer than the notice before a charge, 3 days by default.

In [a file to import](import-export.md), the same list is `"modules": { "subscriptions": { "intervals": [14, 30, 45] } }`. A product without it is sold once only, and an import replaces what was chosen in the admin.

**When you remove an interval**, or stop the subscriptions to a product, the customers who have it receive one more delivery, then their subscription ends. The email before that delivery tells them. They can keep the subscription by choosing an interval that the product still has.

**When you withdraw a product**, that is, delete it or turn it back into a draft, nothing is charged any more. The following night, its subscribers get an email, and their subscription ends. A product that is back before the night changes nothing for them.

**When you turn the module off**, nothing is charged any more, and its page asks you to confirm. The subscriptions wait, with their dates, and go on when you turn it on again. To end them, cancel them in the admin first.

The terms of sale of the template have a sample section about subscriptions: have it checked, or remove it when you sell none.

## 3. Take real payments

1. Install [the module](modules.md#add-update-or-remove-a-module) of Stripe, of PayPal or both. In the admin, under **Configuration**, **Modules and themes**, set them up with the keys of your account.
2. Create the webhooks at the providers. The page of the modules shows their addresses:

| Provider | Address | Events |
|---|---|---|
| Stripe | `/hooks/payment/stripe` | `payment_intent.*`, `charge.dispute.*`, `refund.failed` |
| PayPal | `/hooks/payment/paypal` | `CHECKOUT.ORDER.APPROVED`, `PAYMENT.AUTHORIZATION.*`, `PAYMENT.CAPTURE.*`, `PAYMENT.REFUND.FAILED`, `CUSTOMER.DISPUTE.*` |
| Stripe Connect, for affiliate payouts | `/hooks/payouts/stripe` | `account.updated`, `transfer.reversed` |
| PayPal Payouts, for affiliate payouts | `/hooks/payouts/paypal` | `PAYMENT.PAYOUTS-ITEM.*`, `PAYMENT.PAYOUTSBATCH.DENIED` |

An event that the store does not use changes nothing. When a message is lost, the store reads the payments that wait by itself, every 10 minutes.

3. Turn **Orders without payment** off, if you used it.
4. Fill in **Store settings**, **Invoices**: see [Invoices, VAT and disputes](invoices-and-disputes.md).
5. Place an order with the provider's test account before you use live keys.

## 4. Ship the orders

- **You ship them yourself**: turn **External supplier** off in **Configuration**, **Shipping and suppliers**, and write your shipping prices.
- **A supplier ships them**: write its module, or place the orders on its website by hand. A new store starts with a supplier **By hand**.

[Ship the orders](supplier-adapter.md) explains both.

## 5. Open the checkout

A new store has [no checkout](settings.md#no-checkout): visitors see the products and cannot order. When the payments, the shipping prices and the legal pages are ready, turn **No checkout** off in **Store settings**, **Checkout**.

## 6. Go live

The [operations guide](operations.md#put-it-online) puts the store on a server with three commands, then the [emails](emails.md) and [analytics](analytics.md) guides. A store sends no email until you [choose how](emails.md#send-the-emails): customers get no confirmation and cannot sign in.
