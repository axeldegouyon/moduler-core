# Open a store

You get a store that takes a test order on your computer, then replace what is specific to your brand.

## Before you start

You need Node.js 22.23.4 or later, Docker, and a repository of your own: open `moduler-store` on GitHub and choose **Use this template**.

## 1. Run the store

```sh
npm ci
npm run setup      # writes .env, with random secrets
npm run services   # starts PostgreSQL in Docker
npm run migrate
npm run configure  # settings, regions, languages, drafts of the pages, public key
npx @modulerjs/store-testkit samples   # optional: sample products, only in an empty store
npm run dev
```

The storefront is on <http://localhost:3000> and the admin on <http://localhost:9000/app>. Orders are placed without money.

Each service has a [sandbox](modules.md#sandboxes) for development, which you turn on in the admin, under **Configuration**, **Modules**. With the one of the emails, those of the store are pages in `apps/backend/.sandbox/emails`.

Create your account, then set up a second factor in your profile: the admin stays closed without one.

```sh
OPERATOR_EMAIL=you@example.com OPERATOR_PASSWORD="at least 12 characters" npm run operator
```

It makes you an owner. Do not use `medusa user`: its accounts have no role, and the admin refuses them.

## 2. Make it yours

Everything is in the admin, and shows in the store at once:

| What | Where |
|---|---|
| Name, company, returns, delays, features | **Configuration**, **Store settings** |
| Who ships the orders, and the shipping prices | **Configuration**, **Shipping and suppliers**. See [Ship the orders](supplier-adapter.md) |
| Regions with their currency and VAT, languages, theme | **Configuration**, **Regions and theme** |
| Payments, emails, analytics and the other services | **Configuration**, **Modules**. See [Modules](modules.md) |
| Legal pages, articles, texts of the home page and of the product page, pictures | **Content**. See [Pages, blog and pictures](pages.md) |
| Products, categories, bundles, prices, safety information | **Products**, or a [catalog file](#import-a-catalog) |

Only the design is code: colours, fonts, header, layouts. See [Themes](themes.md).

[Change the settings](settings.md) says where each setting is, and why.

The backend and the storefront refuse to start when a secret of `.env` is missing, and name it.

**Before you open**, publish the legal pages. A new store has drafts of them with a sample text: complete them, and have them checked by counsel. **Pages and blog** says which ones are missing.

### Import a catalog

Write your products in `local/catalog.json`, with your pictures next to it. Git ignores `local/`: a private catalog stays on your computer.

```json
{
  "categories": [
    {
      "handle": "mugs",
      "name": "Mugs",
      "translations": { "fr": { "name": "Tasses" } }
    }
  ],
  "products": [
    {
      "handle": "stoneware-mug",
      "title": "Stoneware mug",
      "description": "Holds 300 ml.",
      "categories": ["mugs"],
      "images": ["images/mug.webp"],
      "variants": [{ "sku": "MUG-1", "title": "Slate", "weightG": 350, "prices": { "eur": 18 } }],
      "translations": { "fr": { "title": "Tasse en grès", "description": "Contient 300 ml." } }
    }
  ]
}
```

```sh
npm run import -- local/catalog.json
```

The [sample catalog](../../packages/store-testkit/demo/catalog.json) shows every field: options, bundles, prices by quantity, safety information.

Running it again changes only what differs, by handle and SKU. On a server, `local/` is available to the `migrate` container:

```sh
docker compose run --rm migrate medusa exec ./src/scripts/import.js local/catalog.json
```

### Test the store

```sh
npx @modulerjs/store-testkit
```

It builds the store, starts it on ports 3100 and 9100 with sample products, and tests it in a browser: a purchase, a withdrawal, accessibility, speed. It uses a database of its own, on the server of `DATABASE_URL`, and none of the outside services of `.env`. At the end it deletes this database and the pages it built, so nothing of the test reaches your store. When a test fails, it says where the logs are.

### Sell by subscription

1. In the admin, under **Store settings**, turn **Subscriptions** on. They need [Stripe](#3-take-real-payments), which saves the customer's card.
2. On the page of a product in the admin, open **Subscription**, tick **Offer this product by subscription** and give its intervals in days, such as `14, 30, 45`. Each product has its own, and each interval must be longer than the notice before a charge, 3 days by default.

In a catalog file, the same list is `"subscriptionIntervalsDays": [14, 30, 45]`. A product without it is sold once only, and an import replaces what was chosen in the admin.

**When you remove an interval**, or stop the subscriptions to a product, the customers who have it receive one more delivery, then their subscription ends. The email before that delivery tells them. They can keep the subscription by choosing an interval that the product still has.

**When you turn subscriptions off**, every subscriber gets this last delivery and its email. To stop all payments at once instead, cancel the subscriptions in the admin first.

The terms of sale of the starter have a sample section about subscriptions: have it checked, or remove it when you sell none.

## 3. Take real payments

1. In the admin, under **Configuration**, **Modules**, set up **Stripe**, **PayPal** or both, with the keys of your account.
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

Use `npm run deploy` and the [operations guide](operations.md) to put the store on a server, then the [emails](emails.md) and [analytics](analytics.md) guides. A store sends no email until a module of the emails is turned on: customers get no confirmation and cannot sign in.
