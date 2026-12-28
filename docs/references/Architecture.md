# Moduler – Architecture

## Informations

![Class diagram](../images/class-diagram.png)

### Languages

| Language | Where |
|---|---|
| TypeScript | Medusa plugin, storefront package, modules, themes, template |
| TSX (React) | Admin extensions and storefront components |
| Markdown | Pages and emails written in the admin |
| Shell | Database creation and backups of the template |
| CSS | Design tokens, components of the storefront package, themes |
| YAML | Docker Compose stack and CI |
| PlantUML | Diagrams |

### Users

| User | Who | What they can do |
|---|---|---|
| Shopper | Visitor who buys as a guest | Browse, buy, follow an order, withdraw, leave a review, manage privacy choices |
| Customer | Shopper with an account | Everything a shopper can do, plus see past orders, reorder, save cards, manage subscriptions |
| Operator | Person who runs the store from the admin | Manage catalog, orders, supplier queue, claims, reviews, subscriptions, affiliates, webhooks, reports, invoices, disputes, pages, texts, pictures, suppliers, modules, themes, accounts and the settings of the store, within their role: owner, manager or support. In the supplier queue, sees customer addresses only for orders in that queue |
| Affiliate | Partner who promotes the store | Share a code or a link, earn commissions, follow payouts |
| Store developer | Developer who opens a store from the template | Write a theme, a file to import, or a module for a service |

## Interactions

### Actors

![Architecture](../images/architecture.png)

| Actor | Kind | Direction | Communication |
|---|---|---|---|
| Browser: cart, checkout, account, forms, events, consent | Internal | Calls the storefront | `/api/store/*`, the only API a browser uses: listed routes, same-origin requests, session and cart in `HttpOnly` cookies |
| Storefront: catalog and pages | Internal | Calls us | Medusa store API and Moduler API routes from Next.js server components, cached until what they show changes; publishable key + shared secret, so that the limits per visitor do not count the pages |
| Storefront: `/api/store/*` | Internal | Calls us | The same APIs from its route handler; publishable key + cart id, customer or affiliate session where an account is needed, signed tokens for email links |
| Backend: catalog or setting changed | Internal | Calls the storefront | `POST /api/store/revalidate?what=catalog`, `settings` or `pages`, with the products that changed when they are known; shared secret |
| Backend: a module of a CDN | Internal | Called by the storefront | `POST /store/moduler/cdn` with the pages to forget: the backend has the key of the CDN, and calls it; shared secret |
| `infra/server/apply.mjs`, a script of the server | Internal | Reads the requests of the backend | One file in a shared folder, which makes systemd start the script: the names of the packages and what to do with them, the archives of other authors next to it, a question about new versions, or the switch of the automatic updates. The backend can only read the answers |
| npm registry | Third party | Called by the commands of the store | Search, versions, download and signature of the packages of `@moduler`; once a night, or when someone asks. Also the names that an archive cannot take |
| Command line: end of a deployment | Internal | Calls the storefront | `POST /api/store/prepare`, from the container of the storefront, which holds the shared secret |
| CDN: Cloudflare, Fastly or Amazon CloudFront | Third party, optional | Both | Passes the visitors on to Caddy, and keeps the pages. The backend asks its API to forget them; a token that can only do this |
| Admin | Internal | Calls us | Medusa and Moduler admin API routes from the operator's browser; admin session with strong password and second factor (TOTP) |
| Storefront: addresses | Internal | Calls us | `GET /store/moduler/addresses/<kind>/<path>` when a page is built, to know what an address shows, or where an old one leads; publishable key and shared secret |
| Stripe | Third party | Both | Payment Element in the browser (publishable key); Stripe API from the backend (secret key), including Connect for affiliate payouts; signed webhooks, disputes included |
| PayPal | Third party | Both | JS SDK buttons in the browser (client id); REST Orders API and Payouts from the backend (secret); verified webhooks |
| Supplier | Third party | Both | Supplier API through the module of the store (API key); callbacks with a signature or token |
| Email service | Third party | Called by us | Emails from the backend, by SMTP (user and password) or through a module of the store |
| Marketing tool | Third party, or a server of the operator, outside of the store | Called by us | Profiles, events from the outbox and hourly reading of opt-outs, through `MarketingGateway`; with Dittofeed, write key and admin key |
| Analytics tool | Third party, or a server of the operator, outside of the store | Called by the browser, or by us for a server-side sink | Script loaded by a `Tracker`; with Umami, website id |
| Meta | Third party | Called by us and the browser | Browser Pixel and server Conversions API, with marketing consent; access token in the backend |
| Google Ads | Third party | Called by the browser | Google tag with Consent Mode, loaded after marketing consent |
| Other CRM or tools | Third party | Called by us | Outgoing HTTPS webhooks; HMAC signature, one secret per endpoint |

### Security

| Boundary | Between | Main controls |
|---|---|---|
| TB1 | Public internet and storefront / store API | Same-origin check and allow-list of routes in the storefront, server-side validation, rate limits per visitor address. Order status needs a signed expiring link (HMAC) or order number + email. The address of a visitor is the one of the connection; behind a CDN, the one it gives, believed only from its networks. No answer reveals whether an order, email or code exists. Security headers and a content security policy on every page |
| TB2 | Supplier and order data | Adapter receives only fulfilment fields. Callbacks checked by the adapter by signature or token (constant-time compare), then processed exactly once through an inbox |
| TB3 | Events and marketing tools and store backend | Meta and marketing webhooks receive events only with marketing consent (`ConsentGuardSink`); the marketing tool only for people whose email the store has. A module states the consent it needs, and Moduler enforces it. Webhooks are HTTPS only, signed per endpoint, never sent to private or local addresses |
| TB4 | Payment providers and store backend | Card data never reaches the server. Webhook signatures verified; the cart completes once, whatever the number of webhooks. Payout and dispute webhooks go through the inbox |

| Rule | Why |
|---|---|
| Customers and affiliates have no password: a signed link in an email signs them in, once | Nothing to guess, leak or reset, and the email is verified |
| Only operators have a password: 12 characters at least, and no admin screen opens without a second factor | The admin reaches every customer's data |
| Every admin route belongs to an area that names the roles allowed; a route that is in none is for owners only | A new route of Medusa or Moduler stays closed until someone decides |
| Failed sign-ins slow the next ones down, per address and per email, and never lock an account | Guessing takes too long, and nobody can keep an operator out on purpose |
| The text of a page of the admin is plain Markdown: neither HTML nor code | An operator who writes a page cannot run a script in the browser of a customer |
| Consent is checked by Moduler, not by the adapters | A new tool cannot forget it |
| A key of a module is encrypted in the database with a key of the environment; the admin shows only whether it is set, and only owners change it | A leaked database, backup or admin session gives no key |
| The secrets that the server needs to start are environment variables | They are never in a setting, which the browser may receive |
| The admin never controls the server: an owner who is signed in with their second factor leaves the names of official packages in a folder, and a command of the server checks their signature. A key of the API cannot do it | New code runs with all the rights of the store |
| An archive of another author is read with limits, and checked before it is written: its files, its name, its dependencies and its variables. Its `scripts` are never run. An owner uploads it, and the log keeps its SHA-256 | Nobody signed it. The checks stop accidents and tricks at the installation, not a module that means harm: the operator has to trust its author |
| A module or a theme only names variables that start with its own name, and the containers receive no other one | A package cannot replace a secret of the store |
| The storefront receives the settings of a list, without costs, margins or promotion names | A new setting stays private until someone adds it to the list |
| Every change made in the admin, Medusa's screens included, is a row of `audit_log`, with the names of the fields and no personal value; the database refuses to change a log or an invoice | We can tell who changed what, and nobody can hide it |
| The delays of failed sign-ins are in the database, under a keyed hash. The rate limiter counts in Redis for one minute, under a keyed hash too, and an IPv6 network counts as one address | Several backends share one limit, and the address of a visitor is not readable on the disk. When Redis does not answer within half a second, the requests pass without this limit, so that the store keeps selling: the delays of the sign-ins and of the order lookups still protect them |
| The browser learns whether a variant is in stock, never how many are left | A competitor could follow the sales |
| Logs hold no email, phone, address or payment data; the logger removes them | Logs are read and kept more widely than the database |

### Modules

#### Class

| Module | Role | Main classes |
|---|---|---|
| Settings | What the operators choose about their store: settings, regions, languages, theme, modules | `SettingsModuleService`, `SettingsDesk`, `SetupDesk`, `ModuleRegistry`, `ModulesDesk`, `PackageScripts`, `PackagesDesk` |
| Shop | Texts and pictures of the theme, written in the admin | `ShopModuleService`, `ShopDesk` |
| Product information | Safety information, approved claims, daily prices and translations | `ProductInfoModuleService`, `CatalogImport`, `CatalogTranslations`, `PriceHistory` |
| Supply | Supplier orders, stages, shipments, shipping rates, supplier catalog | `SupplyModuleService`, `OrderRouting`, `OrderStatusSync`, `OrderStatusService`, `ShippingQuoteService`, `SupplierSync`, `CatalogSync`, `SupplierProducts`, `Suppliers`, `SupplierDesk`, `OwnDelivery`, `ManualSupplierAdapter`, `SupplierGateway`, `SupplierGatewayRegistry`, `StatusMap`, `ShippingPricePolicy`, `SupplierFulfillmentProvider` |
| Orders | Capture and routing, withdrawal, cancellation, returns and one-click buy | `CustomerOrdersModuleService`, `OrderLifecycle`, `Withdrawals`, `OrderChanges`, `SavedCards`, `CardPayments`, `AccountCarts`, `OneClickBuy` |
| Subscriptions | Intervals of a product, subscriptions, renewals and their notices | `SubscriptionsModuleService`, `Subscriptions`, `SubscriptionRenewals`, `SubscriptionNotices` |
| Promotions and affiliates | Single-use coupons, creator codes, attribution, commissions, payouts | `AffiliatesModuleService`, `CouponIssuer`, `CartCodes`, `AffiliateDesk`, `AffiliatePortal`, `AffiliatePayouts`, `AffiliatePayoutGateway` |
| Events, consent, privacy | Outbox, webhook inbox, sinks, lifecycle events, emails, consent records, export, erasure and retention | `EventsModuleService`, `EventPublisher`, `EventDispatcher`, `SinkRegistry`, `EventSink`, `ConsentGuardSink`, `MarketingSink`, `OrderEmailSink`, `OutgoingWebhookSink`, `WebhookEndpoints`, `LifecycleScheduler`, `MarketingGateway`, `MarketingProfiles`, `TransactionalMailer`, `Emails`, `PrivacyService`, `DataRetention`, `OrderRetention` |
| Reviews | Invites, reviews, photos, moderation | `ReviewsModuleService`, `ReviewDesk` |
| Logs | Changes of the admin and sign-ins | `LogsModuleService`, `ActivityLog` |
| Accounts | Roles of the operators, invitations, delays after failed sign-ins; the customers and the operators together, for the commands | `AccountsModuleService`, `Accounts`, `People`, `SignInGuard` |
| Invoices | Invoices, credit notes, VAT per country | `InvoicesModuleService`, `Invoices` |
| Disputes | Payments contested at any provider | `DisputesModuleService`, `Disputes`, `DisputeProvider` |
| Pages | Pages and articles written in the admin | `PagesModuleService`, `Pages` |
| Emails | Words of the emails written in the admin, and the making of each email | `EmailsModuleService`, `EmailDesk`, `EmailComposer`, `EmailLayout` |
| Media | Pictures of the pages | `MediaModuleService`, `MediaLibrary` |
| Addresses | Address, title and description of products and categories in each language; old addresses | `CatalogTextsModuleService`, `RedirectsModuleService`, `Addresses` |
| Reporting | Unit economics and daily P&L | `ReportingModuleService`, `UnitEconomics` |

A module service holds the tables of its module and the rules on them. The classes in `services/` use them together with Medusa's modules. `runtime.ts` builds them all from the environment and the database, and again once a setting or a module changes.

#### Where a setting is

| Place | Content | Read by |
|---|---|---|
| Table `store_setting`, one row per setting | What an operator decides. `packages/config/src/settings.ts` has the schema, the defaults, and the checks between settings | Backend: `SettingsModuleService`, at most 5 seconds late in another process. Storefront: `LiveConfig`, through `/store/moduler/settings` |
| Table `store_setting`, row `setup` | Regions, languages and theme. The schema is in `packages/config/src/store-setup.ts` | The same |
| Table `store_module` | Which modules are on, with their settings and their encrypted keys | `ModuleRegistry`. The storefront receives only what a page needs of those in use |
| Table `supplier` | The suppliers and their accounts, with their encrypted keys | `Suppliers` |
| Environment | What the server needs before it can read the database: its addresses, Redis, the addresses of the store, the security keys | Both, at start |

`BaseConfig` is what is known at start, `StoreState` what the database holds, and `StoreConfig` both together. A setting has one place only. To add one, add it to the schema with a default, and its label to `@moduler/languages`: the admin page, the validation and the row in each store follow.

#### Modules and themes of a store

`local/modules/<family>-<name>/` and `local/themes/<name>/` hold source files that the store owns. The packages of Moduler are copied there. The folders are the only list: there is no file and no table of what is installed.

| Who | Reads |
|---|---|
| Backend | `loadModules` runs `index.ts` and `server.ts` of each module at start, `loadThemes` the emails and the texts of each theme. `PackageScripts` runs `install.ts` of each one at every deployment, and `remove.ts` when someone deletes its data |
| Storefront | Its build takes `browser.ts` of each module and every theme. The database says which ones a page uses, so turning a module on or changing the theme needs no build |
| Commands of the store | The version is in the `package.json` of the folder. npm gives the others, with the versions of Moduler that each one accepts. To know whether the store changed a folder, they compare it with the same version from npm; for one that came from an archive, with the hash in its `.archive.json` |
| Git | The themes and the modules that the store writes. What a command installs has a `.gitignore` of its own that leaves it out: a server keeps it through the updates and in its nightly backup |
| Database | `store_module`: which ones are on, their settings and their keys. It keeps them after a removal, unless its data is deleted too |
| `local/.env` | The variables that the package names in its `.env.example`, if any. The commands copy them to `local/state/modules.env` and `local/state/themes.env`, which the containers read |

A removal with the data goes in this order: the new version of the store starts without the package, then the image of the version before runs `remove.ts`, because it is the last one that has it. So a build that fails deletes nothing.

A payment provider is the exception: Medusa starts them with the backend, so all of them start, and each one reads its account at each use.

#### One name per feature

A feature that a store can have or not, such as subscriptions, affiliates or reviews, has one plural name, used everywhere:

| Where | Content | Example |
|---|---|---|
| `packages/core/src/modules/<name>/` | Its own data module: tables, rules on them, migrations. No other feature shares it | `modules/subscriptions/` |
| `packages/core/src/services/<name>/` | Its logic | `services/subscriptions/` |
| `src/api/admin/moduler/<name>/`, `src/api/store/moduler/<name>/` | Its routes. A route about one product is under `products/[id]/`, and the signed-in space of affiliates is `affiliate-portal/` | `api/store/moduler/subscriptions/` |
| `src/admin/routes/<group>/<name>/` | Its page in the admin, in the group of the menu: `content`, `marketing` or `configuration`. The pages about orders are at the root, because the menu puts them under the **Orders** of Medusa | `admin/routes/marketing/reviews/` |
| `packages/storefront/src/<name>/` | Its pages in the storefront | `subscriptions/` |
| `flags.<name>` and `<name>` in the settings | Its switch and its settings | `flags.subscriptions`, `subscriptions` |

What serves several features keeps its own folder: `services/payouts/` sends money, and the affiliates use it.

### Packages

| Package | Use |
|---|---|
| Medusa | Products, carts, orders, customers and promotions; extended through a plugin, never forked |
| Medusa Stripe provider | Payments and saved cards, in `module-payment-stripe` |
| Medusa fulfillment provider interface | Shipping options and calculated prices, served from local rates |
| Medusa Translation Module | Product, category and option texts in each language |
| `Intl` of JavaScript | Plural rules, dates, amounts and language names, without a library |
| Medusa Auth Module | Multi-factor authentication for admin users |
| Next.js, React | Storefront package and themes |
| next-mdx-remote | Pages of the storefront: plain Markdown from the admin, with the products and the settings a page may show |
| react-markdown, remark-gfm | Preview of a page in the admin |
| PDFKit, DejaVu fonts | Invoices and packing slips in PDF |
| Zod | Validates the settings and incoming requests; its schemas also give the forms of the settings and of the modules |
| Nodemailer | Sends the emails by SMTP, in `module-email-smtp` |
| sharp | Re-encodes the pictures of reviews and of the media library, which removes their metadata |
| PostgreSQL | Store data |
| Redis | Queues and locks, the cache of the catalog, and the counts of the rate limiter. A server needs it; in development, a store also runs without it |
| ioredis | The connection of the rate limiter to Redis, the library that Medusa already brings |
| Playwright, axe, Lighthouse | Test purchase, accessibility and performance budgets of the template |
| TypeDoc | Documentation site and API reference |

### Patterns

| Pattern | Where | Why |
|---|---|---|
| Port + Strategy | `SupplierGateway`, `TransactionalMailer`, `MarketingGateway`, `EventSink`, `Tracker`, `AffiliatePayoutGateway`, `DisputeProvider`, `CardPort` | A store changes its supplier, email, marketing, analytics or payment service with one module and one choice, without a Moduler release |
| Descriptor + Factory | `defineModule`, `defineServer`, `ModuleRegistry` | One definition gives the form, the secrets, the consent and the security policy of a service, so that neither the core nor the storefront package knows any service; the registry builds the adapter of each module in use, and again when its account changes |
| Factory | `SupplierGatewayRegistry`, `SinkRegistry` | One adapter for each supplier of the database, one sink for each analytics module and each webhook endpoint |
| Null object | `NO_ADAPTERS`, suppliers `own` and `manual` | A family without any module has an adapter that does nothing, so no service asks whether there is one. A store that ships by itself, or by hand, goes through the same checkout and the same order pages as one with a supplier |
| Proxy | `providers/module-payment` | Medusa builds a payment provider once, at start; this one builds the real one with the account of now |
| Anti-corruption layer | `SupplierOrderSnapshot`, `StatusMap` | Translates supplier status codes to Moduler's stages, so no service or customer page depends on a supplier string; the raw status is kept for operators only |
| Strategy + Decorator | `ShippingPricePolicy`, `FreeOverThresholdPolicy` | Lets each store price shipping its own way and keeps supplier cost separate from the customer price |
| Cache (read model) | `ShippingQuoteService`, `SupplierSync` | Checkout reads only local rates, so a supplier outage never stops a payment |
| Adapter | `adapters/`, `SupplierFulfillmentProvider` | Isolates third-party APIs |
| Transactional outbox + Observer | `EventPublisher`, `EventDispatcher`, `EventSink` | Medusa's event bus is not transactional with the database; the outbox ensures no order event is lost, fans it out to every sink, and gives each event an id that lets a sink drop a repeat |
| Inbox | `EventsModuleService.processWebhookOnce` | Suppliers and payout providers may send a webhook twice; each one is recorded and processed once |
| Decorator | `ConsentGuardSink` | Keeps an event from every sink whose purpose the person did not accept |
| Workflow with compensation | `workflows/hooks/complete-cart.ts` | The order's outbox row is written inside Medusa's cart completion, and removed if the completion fails |
| Idempotent service + job | Routing, status sync, returns, payouts, renewals | Each step is safe to repeat and a job repeats what is not finished, from a list written with the order, so a crash or an outage at a supplier or a bank needs no rollback across systems |
| Backend for frontend | `StoreApi` | The browser never holds a key or a session token, and the backend is not on the public internet except for webhooks and the admin |
| Port + fakes | `Prompter`, `Runner` in the commands of the store | The same deployment asks a person or reads variables, and its tests need neither a terminal nor Docker |
| Allow-list decorator | `catalogOnly` | Medusa has one switch to cache all its queries, customers and rights included; this keeps the catalog and refuses the rest, even what Medusa adds later. Only the sign-ins that wait for a second factor are let through: Medusa keeps them nowhere else |
| Composition root | `runtime.ts`, `StoreConfig` | Single entry point for the settings and the adapters. What is known at start is checked at start, and a changed setting is checked before it is saved |
| Mailbox | `PackagesDesk` in the core, `Applier` in the commands of the store | The backend writes a request, a script outside of the containers does it, then stops: the backend has no right on the server |
| Command object | `commandSchema` and `runCommand` in the core, `Backend` in the commands of the store | The commands of a store send one checked object to the backend, on a computer or in a container. The rules on products, pages and accounts are in the core, once |
| Contract | `Theme` and `defineTheme` in the storefront package | The storefront package prepares what a page needs, the theme draws it: each one changes without the other |
| Append-only table | `audit_log`, `auth_log`, `invoice` | A trigger of the database refuses an update, whatever the code does |
| Tagged cache | `cache-tags.ts` and `Catalog` in the storefront package, `StorefrontCache` and `findChangedProducts` in the core | A changed product refreshes what shows it. A list has the tag of all lists, because Next asks for the tags before the answer: it cannot name the products in it |
| Last known good copy | `Backend` of the storefront package | It keeps the last 200 answers about the settings and the catalog, so that pages still open while the backend restarts |

## Structure

```
moduler-core/
  .github/workflows/       CI: lint, types, tests, audit, docs, release
  .changeset/              pending version bumps and changelogs
  packages/
    config/                @moduler/config: StoreConfig, settings, setup and event schemas (Zod), the definition of a module and of the content of a theme, ports for suppliers, emails, marketing, events, trackers and payments, status map
    languages/             @moduler/languages: texts of the interface, emails and admin, one folder per language
    core/                  @moduler/core, the backend, as a Medusa plugin
      src/
        config/            the Medusa configuration of a store, from its environment and its folders
        modules/           one folder per module above: tables, rules, migrations
        services/          one folder per area: what the routes, jobs and subscribers call
        adapters/          webhooks, order emails, marketing events, supplier without an API
        providers/         fulfillment, notification, payment and cache providers of Medusa
        workflows/hooks/   steps added to Medusa workflows
        jobs/              routing, status, rate, catalog and opt-out sync, event dispatch, lifecycle, prices, commissions, payouts, renewals, margins, invoices, disputes, addresses, retention
        subscribers/       reactions to Medusa events
        api/               store, admin and webhook routes
        admin/             widgets and pages (React + Vite)
          lib/ui/          components, forms, calls to the API and texts, for every page
          lib/editor/      editors of the pages, emails, pictures and search results
          lib/orders/      disputes, invoices and supplier orders
          lib/delivery/    suppliers, shipping prices and costs
          lib/setup/       regions, languages, themes, modules, and what waits for the button "Apply"
        lib/               signatures, encryption, public HTTPS client, CSV, logger, rate limiter
        runtime.ts         builds the services from the environment and the database
      integration-tests/   the core in a Medusa application, over HTTP
    storefront/        @moduler/storefront
      src/
        data/              backend client, live settings, texts of the shop, theme in use, catalog, StoreApi (the handler of /api/store), tags of the cache, preparation of the pages, what a CDN has to forget
        client/            store and cart context, forms
        checkout/          checkout, payment renderers
        components/        unstyled components
        orders/            order status and withdrawal pages
        reviews/           reviews of a product, and the form of the email
        account/           account, sign-in, one-click buy
        subscriptions/     a subscription in the account, and from an email
        affiliates/        affiliate links and portal
        consent/           banner and ConsentManager
        tracking/          track(), TrackingScripts, events to the backend
        pages/             pages of the admin, and what they may show
        theme/             what a theme provides and receives, and what each page gives it
        proxy.ts           language of an address, security headers, rules of the caches
        seo/               sitemap, robots, canonical URLs, structured data
    module-*/              @moduler/module-<family>-<name>, one per outside service, and a sandbox per family
      src/
        index.ts           definition: settings, secrets, consent, addresses
        server.ts          adapters for the backend
        browser.ts         trackers or payment component for the storefront
        install.ts         prepares the database for it, at each deployment
        remove.ts          deletes its data
    theme-linen/           @moduler/theme-linen, the first theme: one file for each design, in layout, pages, product, category and email
    <family>-testkit/      @moduler/<family>-testkit, the tests that every module of a family must pass
    theme-testkit/         @moduler/theme-testkit, a command that checks the themes of a store
    store-testkit/         @moduler/store-testkit, a command that tests a whole store in a browser
      demo/                sample products, their pictures and an article
      src/checks/          test purchase, accessibility and performance budgets
  scripts/                 local registry
  docs/
    README.md
    guides/                how-to guides
    references/            architecture, database
    diagrams/              PlantUML sources
    images/                rendered diagrams

moduler/                   the template, in its own repository, copied to open a store
  moduler                  starts the commands of the store: `./moduler <command>`
  cli/                     these commands. `commands.ts` lists them, with their flags and their help. `develop.ts` is behind `npm run dev`, `npm start` and `npm stop`
  local/                   what belongs to this store; Git ignores everything but its themes and its modules
    .env                   variables of the store, with its secrets
    backups/, state/       copies of its data; what the commands keep for themselves
    themes/<name>/         design of the shop and of the emails, with its words: Linen at first, downloaded from npm; the admin chooses one
    modules/<family>-<name>/ the outside services, downloaded from npm; empty at first, and the admin turns them on
  apps/
    core/                  Medusa app: core, and its scripts: prepare the database, run a command of the store, create an operator, prepare the store of a developer
    storefront/            Next.js app: pages that load the data and give it to the theme, list of the themes and of the browser parts of the modules
  infra/                   Caddy, Postgres, backup, uptime checks, and `server/`: its preparation, and the script that does what the admin asks for
  compose.yaml             one stack per store
  .env.example             names of the variables, without the secret values
```

### Dependencies

An arrow reads "depends on".

```
store apps    -> storefront, core, config
store themes  -> storefront; config, for the emails. Found by name, from the database
store modules -> config. Found by folder
storefront    -> config, languages
core          -> config, languages
module-marketing-dittofeed -> languages
languages        -> config
<family>-testkit -> config; the sandbox of the family in its tests
theme-testkit    -> config; the storefront package and the React of the store it checks
store-testkit    -> config; the core of the store it fills
module-*         -> config; the testkit of the family, in its tests
cli of a store   -> nothing of Moduler: a server runs it without a build and without the rest of the store
```

The ports are in `@moduler/config`, and those of the browser in its entry `browser`, so that a module depends on neither the core nor the storefront package.
