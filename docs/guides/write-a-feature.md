# Write a feature

A feature is a [module](modules.md) that adds a part to the store: a kind of product, a way to sell, a page. It has its own tables, its settings, its screens in the shop and in the admin, and its texts. The store works the same without it.

Read [Write a module](modules.md#write-a-module) first: the files, the two scripts, the archive to share it and how Node.js reads TypeScript are the same.

```
local/modules/wishlist/
  package.json
  src/index.ts      what it is, its settings, the addresses of its pages
  src/settings.ts   each setting, with its limits and what a new store starts with
  src/server.ts     what it does
  src/install.ts    its tables
  src/remove.ts     deletes them
  src/admin.ts      what it adds to the admin
  src/shop/         what it adds to the shop
  src/i18n/         its texts, by language
```

`package.json` has an entry for each part, as `packages/module-reviews/package.json` shows: `.`, `./server`, `./install`, `./remove`, `./admin` and `./shop`. It asks for `@moduler/sdk` and `@moduler/core`, then `@moduler/admin` or `@moduler/storefront` if it has screens there.

## Four rules

1. **Only the owner writes in a table.** A module may read the tables of the store, and link its own to them. To change something of the store, it calls a service of the core.
2. **The core never names a module.** It asks all of them, at the moments below.
3. **Two modules never import each other.** They meet through the core: a hook, an event, a service.
4. **Everything about the feature is in its folder**, so that removing the folder removes the feature.

## What it is

```ts
// local/modules/wishlist/src/index.ts
import { defineModule } from "@moduler/sdk";
import { settings } from "./settings.ts";

export default defineModule({
  family: "feature",
  name: "wishlist",
  title: "Wishlist",
  settings,
  addresses: { wishlist: { fr: "favoris", es: "deseos", de: "merkliste" } },
});
```

| Key | Use |
|---|---|
| `settings` | What an operator chooses. Each one has its limits and its default together. A new store starts with the defaults; the database then holds the values, so an update that changes a default changes no store |
| `check` | What a schema cannot say, such as two settings that go together |
| `needs` | What it cannot work without: `cards`, a payment that keeps cards |
| `access` | Who uses each part of its admin: `care`, `shared`, `management` or `owners`. Managers by default |
| `addresses` | The first word of the address of each of its pages, in each language. No page of the store can take them |
| `purposes` | The consent it needs |
| `events` | The events that it publishes |
| `pages` | What the legal pages say about it. A new store has it in its first drafts |
| `productKind` | The [kind of product](#sell-a-kind-of-product) that it brings, for the family `product` only |
| `forBrowser` | The settings that everybody may see |

## Its server

```ts
// local/modules/wishlist/src/server.ts
import { defineFeature, ownTables } from "@moduler/core/module";
import wishlist from "./index.ts";
import { routes } from "./routes.ts";
import type { WishlistTables } from "./tables.ts";
import { Wishlists } from "./wishlists.ts";

export default defineFeature(wishlist, {
  tables: ownTables<WishlistTables>("wishlist"),
  routes,
  build(core) {
    const wishlists = new Wishlists(core);
    return {
      services: { wishlists },
      hooks: {
        "person.export": async (db, { customerIds }) => ({
          wishlist: await wishlists.of(db, customerIds),
        }),
        "person.erase": (db, { customerIds }) => wishlists.removeOf(db, customerIds),
      },
    };
  },
});
```

`core` is all that the core offers: the database, the changes, the orders, the emails, the events, and the settings of the module. The type `CoreServices` lists it. What is not there can change with any version.

- `core.db` knows the tables of the module and those of the store. The first ones are in a schema of the module, here `module_wishlist`.
- `core.changes.run((db) => …)` is one transaction. A page of the shop that shows what changed is drawn again by itself.
- `build` runs again each time the settings change, so keep nothing in the class. `core.memory` keeps what must stay, such as a session with a service.

| Part | Use |
|---|---|
| `services` | What the routes of the module call |
| `hooks` | What it does at the moments of the store |
| `jobs` | What takes time, done after the answer, and again until it works |
| `tasks` | What comes back at a time of the day, while it is on |
| `sink` | Receives the events of the store |
| `products` | Its kind of product |
| `alerts`, `emails` | Beside `tables`: what it tells the operators, and the emails that it sends. The operators change its emails as the others |

### The moments of the store

| Moments | Hooks |
|---|---|
| Products | `products.shown`, `products.read`, `product.saved`, `product.withdrawing` |
| Cart | `cart.adding`, `cart.prices`, `cart.discounts` |
| Orders | `order.checking`, `order.placed`, `order.cancelled`, `order.value_lost`, `order.delivered`, `order.disputed` |
| Customers | `customer.leaving`, `address.removing`, `customers.deleting` |
| Personal data | `person.export`, `person.erase`, `orders.deleting`, `data.purge` |
| Costs | `products.costs`, `days.costs`, `costs.changed` |
| Payments and services | `payments.planned`, `payout.reported`, `module.stopping` |
| Marketing | `marketing.offer`, `marketing.event` |

The type `StoreHooks` says what each one receives and returns. A hook receives the transaction of what happens: if it throws, nothing happened. It never calls another server: it sends a job, in the same transaction.

**Personal data.** A module that keeps some must answer `person.export` and `person.erase`: this is how the store answers a customer who asks for their data.

### Its routes

`shop` is under `/store/wishlist`, `admin` under `/admin/wishlist` and `hooks` under `/hooks/wishlist`. They answer 404 while the module is off. Check everything that comes in with `readBody` and `readQuery`, limit what a stranger can repeat with `limit`, and prove where a request of `hooks` comes from.

## Its screens

They are built with the store, so a module that is added or removed needs a deployment. Turning it on or off does not.

### In the shop

A file is a page, or a part of one:

```
src/shop/index.ts                    its texts, and what the browser may ask to the backend
src/shop/styles.css                  its styles, made of the variables of the theme
src/shop/pages/wishlist.tsx          the page /en/wishlist
src/shop/pages/r/[handle].tsx        the pages /en/r/…
src/shop/slots/product.summary.tsx   what it shows below the title of a product
```

```ts
// local/modules/wishlist/src/shop/index.ts
import { defineShop } from "@moduler/storefront/shop";
import { SHOP } from "../i18n/index.ts";

export default defineShop({
  texts: SHOP,
  routes: { "GET /": { session: "customer" }, "POST /": { session: "customer" } },
});
```

The browser can call these routes only. Each one says whose session it needs, and whether it is a public form, which is then protected from robots.

| Place | Where it is |
|---|---|
| `layout.top`, `footer.links` | Around every page |
| `product.summary`, `product.options`, `product.story`, `product.after` | The page of a product: below its title, above the button, below the purchase, at the end |
| `cart.line` | Below the name of a line of the cart |
| `checkout.payment` | Above the payments. `useBeforePayment` does something before each one |
| `account` | The account of a customer |
| `background` | Every page, without being seen |

Use the variables of `THEME_TOKENS` and the classes of the storefront, so that the pages look like the theme. A theme can [replace each of these files](themes.md#replace-a-screen).

### In the admin

```ts
// local/modules/wishlist/src/admin.ts
import { defineAdmin } from "@moduler/admin";
import { ADMIN } from "./i18n/index.ts";

export default defineAdmin({
  texts: ADMIN,
  menu: [{ section: "customers", label: "menu.wishlists" }],
  pages: { "": () => import("./admin/wishlists-page.tsx") },
  slots: { customer: () => import("./admin/customer-panel.tsx") },
});
```

- `section` is one of the menu, or a new one with its label and its icon.
- `slots` adds a part to the page of a customer, of an order, of a product or of a variant.
- `@moduler/admin` has the tables, the forms and the buttons of the admin. The form of the settings comes from `settings`: only name each one in the texts, as `setting.<name>`.
- `off.title` and `off.text` ask for a confirmation before it is turned off.

## Its texts

`src/i18n/` has one file for each language. A text that a language does not have shows in English, one by one: start with English only. [Languages](languages.md#in-a-module) explains the plurals.

## Sell a kind of product

A product has one kind, which is the name of a module of the family `product`. `physical`, of `product-physical`, is delivered to an address. A module for files to download, tickets or rentals brings another one:

```ts
family: "product",
name: "downloads", // its folder is `product-downloads`
productKind: { isDelivered: false, needsSafety: false, withdrawal: "order" },
```

| Key | Meaning |
|---|---|
| `isDelivered` | It goes to an address, with a price and a delay. The others need no address |
| `needsSafety` | It cannot be published without its safety information. The EU asks for it for what people buy at a distance: have your choice checked |
| `withdrawal` | From when the customer can withdraw: `delivery`, `order`, or `never` for a service at a given date |

Its server part then has `products`, a `ProductKind`: how many units can be sold, what prevents a publication, what happens when an order is placed, paid, cancelled or given back. The core shares an order between the kinds of its products, and each one receives its own lines only. `packages/module-product-physical/src/kind.ts` is the example.

## Prove it

The folder `tests/` of Moduler Core has what the features of Moduler are tested with: `TestStore` opens a whole store with your module, and `store.shopper` buys in it. See [Prove it](modules.md#prove-it).
