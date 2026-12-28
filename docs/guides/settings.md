# Change the settings of a store

Everything that makes your store yours is in its admin, and works at once. Only what the server needs to start is in a file.

| Place | What it holds |
|---|---|
| **Configuration**, **Store settings** | Name, company and time zone, features, shipping, returns, subscriptions, affiliates, reminders, invoices, margins, limits against abuse, how long data is kept |
| **Configuration**, **Shipping and suppliers** | Who ships the orders, the suppliers, the shipping prices |
| **Configuration**, **Regions and languages** | Regions with their currency and VAT, [languages](languages.md) |
| **Configuration**, **Modules and themes** | The [theme](themes.md) and the [services](modules.md) of the store, with the keys of their accounts |
| **Content** | The [pages, the texts and the pictures](pages.md), and the [emails](emails.md) |
| `local/.env`, on the server | Database, Redis, addresses, security keys, what runs next to the store |

Only an owner changes the configuration.

## In the admin

Open **Configuration**, then **Store settings**. The settings are grouped by topic, and **Edit** opens those of a topic. **Back to default** gives a setting the value that Moduler recommends; the name and the company have none.

- All the values of a form are saved, or none: a refused one is named.
- The storefront shows the change at the next page, legal pages included. Jobs and other processes follow within 5 seconds.
- The activity log says who changed which settings.

The database holds every setting, even those nobody changed, so a backup has them all. A new store gets its name, contact and company from the questions of `./moduler setup --store`, or samples in development, and the defaults of Moduler for the rest. An update adds the new settings with their default, and leaves the others alone.

### Features

| Feature | When you turn it off |
|---|---|
| Reviews | The reviews and the form disappear, and no more email asks for one. Those already written come back with the feature |
| Affiliates | Links and codes stop earning commissions. Affiliates can still sign in, and what they earned is still paid |
| Subscriptions | No new one. Each subscriber gets one last delivery, announced by email, then the subscription ends |
| One-click buy | The button disappears |

Subscriptions and one-click buy need a payment that keeps the cards of customers, such as Stripe: they stay locked until its module is turned on.

### Time zone

**Time zone** says when a day of your store starts and ends: in the reports, on the invoices, for the delivery dates, the days to withdraw, the renewals and the payouts. A new one does not change the invoices already issued.

### Regions

A region is a group of countries with one currency. Each country has its VAT rate, and is in one region only.

- **Payments** limits the ones that the region offers. Without a choice, it offers every payment that is turned on.
- Visitors from a country that no region has see the main one.
- When a region is removed, its open carts are lost and its orders are kept.

## In `local/.env`

`.env.example` lists every variable. The [modules and the themes](modules.md#its-data) that need some add their own. Apply a change on a server with `./moduler deploy`. In development, start the store again.

## Cache of the catalog

The storefront keeps its [pages](operations.md#fast-pages) until what they show changes, so it reads the backend rarely. The backend also keeps its own answers about products, categories and regions, in Redis. It helps a store with many products, or whose products change often.

An answer is kept for five minutes when nothing says that it changed. `CATALOG_CACHE_SECONDS`, in `local/.env`, changes this time; `0` turns the cache off.

- A change in the admin or an import clears it at once, prices and sales included. A sale that starts or ends by its date shows after this time at most. A restored backup empties the cache.
- Carts, stock, payments, orders, customers and the rights of operators are never kept. The price of a cart is always read from the database.
- Medusa still marks this cache as work in progress. If a page shows something old, turn it off to know whether it comes from there.

On our development computer, with the sample products and ten visitors at a time, a list of products takes 80 ms instead of 210, and a product 68 ms instead of 178. Categories gain a quarter, regions nothing.

## In a page

A page shows the current value of a setting with `{{returns.windowDays}}` in the editor of the admin, so that a legal text never contradicts the store. The page changes with the setting. It works for the settings of `identity`, `returns`, `links`, `affiliates`, `lifecycle`, `subscriptions`, `consent` and `retention` that are one number or one text, and for `security.customerSessionDays` and `security.affiliateSessionDays`.

## Several stores on one server

Each store has its own repository, its own images, its own `local/.env` and its own data. In this file, give each one a `COMPOSE_PROJECT_NAME`, an `IMAGE_PREFIX`, its addresses and its ports.
