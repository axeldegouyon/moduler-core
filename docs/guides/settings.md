# Change the settings of a store

Everything that makes your store yours is in its admin, and works at once. Only what the server needs to start is in a file.

| Place | What it holds |
|---|---|
| **Configuration**, **Store settings** | Name, company and time zone, checkout, cart, prices, returns, reminders, invoices, limits against abuse, how long data is kept |
| **Configuration**, **Shipping and suppliers** | Who ships the orders, the suppliers, the shipping prices. With the module `product-physical` |
| **Configuration**, **Regions and languages** | Regions with their currency and VAT, [languages](languages.md) |
| **Configuration**, **Modules and themes** | The [theme](themes.md), the [features and the services](modules.md) of the store, with their settings and the keys of their accounts |
| **Content** | The [pages, the texts and the pictures](pages.md), and the [emails](emails.md) |
| `local/.env`, on the server | Database, Redis, addresses, security keys, what runs next to the store |

Only an owner changes the configuration.

## In the admin

Open **Configuration**, then **Store settings**. The settings are grouped by topic, and **Edit** opens those of a topic. **Back to default** gives a setting the value that Moduler recommends; the name and the company have none.

- All the values of a form are saved, or none: a refused one is named.
- The storefront shows the change at the next page, legal pages included. Jobs and other processes follow within 5 seconds.
- The activity log says who changed which settings.

The database holds every setting, even those nobody changed, so a backup has them all. A new store gets its name, contact and company from the questions of `./moduler setup --store`, or samples in development, and the defaults of Moduler for the rest. An update adds the new settings with their default, and leaves the others alone, even when Moduler recommends another value since then.

### No checkout

A new store has **No checkout** on: visitors can browse and fill their cart, and the checkout says "The checkout is currently disabled. Please retry later." The admin shows **No checkout** at the top of the menu. Turn it off in **Store settings**, **Checkout**, when the store is ready to sell.

- The checkout needs a payment: it does not open without one, and it closes when you turn the last one off. [Orders without payment](modules.md#turn-a-module-on) counts as one.
- An order that a customer was paying when you closed the checkout is still placed.
- The subscriptions that customers already have go on.

### Cart

| Setting | Choice |
|---|---|
| **Buttons of a product** | **Add to cart**, **Buy now**, or both. **Buy now** goes to the checkout with this product only, and keeps the cart of the customer for later |
| **The cart has a page of its own** | Without it, the cart leads straight to the checkout |
| **When a customer enters a second code** | It takes the place of the first one, or it is refused |

### Prices in several currencies

| Method | How a price is made |
|---|---|
| **Typed in for each currency** | You type the price of each product in each currency. A product without a price in a currency is not sold there |
| **Converted from the main currency** | You type the prices in the main currency, the one of the main region. The store multiplies them by **One unit of the main currency is worth** |

Then, for a computed price:

- **Multiply the prices of a country by** raises or lowers every price for a country, with both methods.
- **Round computed prices to a multiple of** and **Then take off** give the prices that you like: a multiple of 1 less 0.01 gives 9.99, a multiple of 100 gives 1500 yen. A price that you typed is never rounded.

A sale follows the same rules. The lowest price of the last 30 days, which the law asks for next to a sale, also follows them: the store keeps the former rates.

The amounts that are not the price of a product, such as the shipping prices, free delivery and the fixed discounts, are typed in each currency.

### Time zone

**Time zone** says when a day of your store starts and ends: on the invoices, for the days to withdraw, and for the modules: the delivery dates, the reports, the renewals and the payouts. A new one does not change the invoices already issued.

### Regions

A region is a group of countries with one currency. Each country has its VAT rate, and is in one region only.

- **Payments** limits the ones that the region offers. Without a choice, it offers every payment that is turned on.
- Visitors from a country that no region has see the main one.
- When a region is removed, its open carts are lost and its orders are kept.

## In `local/.env`

`.env.example` lists every variable. The [modules and the themes](modules.md#its-data) that need some add their own. Apply a change on a server with `./moduler deploy`. In development, start the store again.

## Cache of the catalog

The storefront keeps its [pages](operations.md#fast-pages) until what they show changes, so it reads the backend rarely. The backend also keeps its own answers about products and categories, in Redis, which every process shares. It helps a store with many products, or whose products change often.

An answer is kept for five minutes when nothing says that it changed. `CATALOG_CACHE_SECONDS`, in `local/.env`, changes this time; `0` turns the cache off.

- A change in the admin or an import clears it at once, prices and sales included. A sale that starts or ends by its date shows after this time at most. A restored backup empties the cache.
- Carts, stock, payments, orders, customers and the rights of operators are never kept. The price of a cart is always read from the database.
- When Redis does not answer, the store reads the database.

On our development computer, with 100,000 products and 300,000 variants, a product takes 1.3 ms instead of 6, and a category 1.6 ms instead of 29. With 16 visitors at a time, one process answers about 4,900 products a second instead of 500.

## In a page

A page shows the current value of a setting with `{{returns.windowDays}}` in the editor of the admin, so that a legal text never contradicts the store. The page changes with the setting. It works for the settings of `identity`, `returns`, `links`, `lifecycle`, `consent` and `retention` that are one number or one text, for `security.customerSessionDays`, and for the settings that a feature shows to everybody, such as `{{subscriptions.noticeDays}}` or `{{affiliates.attributionWindowDays}}`.

## Several stores on one server

Each store has its own repository, its own images, its own `local/.env` and its own data. In this file, give each one a `COMPOSE_PROJECT_NAME`, an `IMAGE_PREFIX`, its addresses and its ports.
