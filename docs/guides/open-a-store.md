# Open a store

You get a store that takes a test order on your computer, then replace what is specific to your brand.

## Before you start

You need Node.js 22.23.4 or later, Docker, and a repository of your own: open `moduler` on GitHub and choose **Use this template**.

## 1. Run the store

```sh
npm ci
./moduler setup --store   # asks a few questions, writes local/.env, and downloads a theme and the modules you choose
npm run services          # starts PostgreSQL and Redis in Docker
npm run setup             # the database, what a new store starts with, and your account
npx @moduler/store-testkit samples   # optional: sample products, only in an empty store
npm run dev
```

The storefront is on <http://localhost:3000> and the admin on <http://localhost:9000/app>. Orders are placed without money.

Each service has a [sandbox](modules.md#sandboxes) for development, which `./moduler setup --store` offers and which you turn on in the admin, under **Configuration**, **Modules and themes**. With the one of the emails, those of the store are pages in `apps/core/.sandbox/emails`.

`npm run setup` asks for your email and a password when the store has no owner. Then set up a second factor in your profile: the admin stays closed without one. Do not use `medusa user`: its accounts have no role, and the admin refuses them.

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
| Name, company, returns, delays, features | **Configuration**, **Store settings** |
| Who ships the orders, and the shipping prices | **Configuration**, **Shipping and suppliers**. See [Ship the orders](supplier-adapter.md) |
| Regions with their currency and VAT, languages | **Configuration**, **Regions and languages** |
| Theme, payments, emails, analytics and the other services | **Configuration**, **Modules and themes**. See [Modules](modules.md) |
| Legal pages, articles, texts of the home page and of the product page, pictures | **Content**. See [Pages, articles and pictures](pages.md) |
| Products, categories, bundles, prices, safety information | **Products**, or [import a file](import-export.md) |

Only the design is code: colours, fonts, header, layouts. See [Themes](themes.md).

[Change the settings](settings.md) says where each setting is, and why.

The backend and the storefront refuse to start when a secret of `local/.env` is missing, and name it.

Redis holds what waits to be done, and keeps the answers about the catalog. A server needs it. On your computer, empty `REDIS_URL` in `local/.env` to work without it: nothing then limits the requests of a visitor.

**Before you open**, publish the legal pages. A new store has drafts of them with a sample text: complete them, and have them checked by counsel. **Pages and articles** says which ones are missing.

### Test the store

```sh
./moduler add -m payment-sandbox -m analytics-sandbox -m supplier-sandbox
npx @moduler/store-testkit
```

The tests use these sandboxes. The second command builds the store, starts it on ports 3100 and 9100 with sample products, and tests it in a browser: a purchase, a withdrawal, accessibility, speed. It uses a database of its own on the PostgreSQL server of the store, the database 15 of its Redis, and none of the outside services of `local/.env`. It refuses a Redis that has something else there. At the end it deletes its data and the pages it built, so nothing of the test reaches your store. When a test fails, it says where the logs are.

### Sell by subscription

1. In the admin, under **Store settings**, turn **Subscriptions** on. They need a [payment](#3-take-real-payments) that keeps the customer's card, such as Stripe.
2. On the page of a product in the admin, open **Subscription**, tick **Offer this product by subscription** and give its intervals in days, such as `14, 30, 45`. Each product has its own, and each interval must be longer than the notice before a charge, 3 days by default.

In [a file to import](import-export.md), the same list is `"subscriptionIntervalsDays": [14, 30, 45]`. A product without it is sold once only, and an import replaces what was chosen in the admin.

**When you remove an interval**, or stop the subscriptions to a product, the customers who have it receive one more delivery, then their subscription ends. The email before that delivery tells them. They can keep the subscription by choosing an interval that the product still has.

**When you withdraw a product**, that is, delete it or turn it back into a draft, nothing is charged any more. The following night, its subscribers get an email, and their subscription ends. A product that is back before the night changes nothing for them.

**When you turn subscriptions off**, every subscriber gets this last delivery and its email. To stop all payments at once instead, cancel the subscriptions in the admin first.

The terms of sale of the template have a sample section about subscriptions: have it checked, or remove it when you sell none.

## 3. Take real payments

1. Install [the module](modules.md#add-update-or-remove-a-module) of Stripe, of PayPal or both. In the admin, under **Configuration**, **Modules and themes**, set them up with the keys of your account.
2. Create the webhooks at the providers. The page of the modules shows their addresses:

| Provider | Address | Events |
|---|---|---|
| Stripe | `/hooks/payment/stripe_stripe` | `payment_intent.amount_capturable_updated`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed` |
| PayPal | `/hooks/payment/paypal_paypal` | `CHECKOUT.ORDER.APPROVED`, `PAYMENT.AUTHORIZATION.CREATED`, `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DECLINED`, `CUSTOMER.DISPUTE.CREATED`, `CUSTOMER.DISPUTE.UPDATED`, `CUSTOMER.DISPUTE.RESOLVED` |
| Stripe Connect, for affiliate payouts | `/hooks/moduler/payouts/stripe` | `account.updated`, `transfer.reversed` |
| PayPal Payouts, for affiliate payouts | `/hooks/moduler/payouts/paypal` | `PAYMENT.PAYOUTS-ITEM.*`, `PAYMENT.PAYOUTSBATCH.DENIED` |

3. Turn **Orders without payment** off.
4. Fill in **Store settings**, **Invoices**: see [Invoices, VAT and disputes](invoices-and-disputes.md).
5. Place an order with the provider's test account before you use live keys.

## 4. Ship the orders

- **You ship them yourself**: turn **External supplier** off in **Configuration**, **Shipping and suppliers**, and write your shipping prices.
- **A supplier ships them**: write its module, or place the orders on its website by hand.

[Ship the orders](supplier-adapter.md) explains both.

## 5. Go live

The [operations guide](operations.md#put-it-online) puts the store on a server with three commands, then the [emails](emails.md) and [analytics](analytics.md) guides. A store sends no email until a module of the emails is turned on: customers get no confirmation and cannot sign in.
