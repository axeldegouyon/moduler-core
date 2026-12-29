# Moduler – Architecture

## Informations

![Class diagram](../images/class-diagram.png)

### Languages

| Language | Where |
|---|---|
| TypeScript | Core, storefront package, modules, themes, template |
| TSX (React) | Pages of the admin and components of the storefront |
| SQL | The schema of the database, in the migrations of the core |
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
| Storefront: catalog and pages | Internal | Calls us | `/store/*` from Next.js server components, cached until what they show changes; shared secret, so that the limits per visitor do not count the pages |
| Storefront: `/api/store/*` | Internal | Calls us | `/store/*` from its route handler; cart id, customer or affiliate session where an account is needed, signed tokens for email links |
| Backend: catalog or setting changed | Internal | Calls the storefront | `POST /api/store/revalidate?what=catalog`, `settings` or `pages`, with the products that changed when they are known; shared secret |
| Backend: a module of a CDN | Internal | Called by the storefront | `POST /store/cdn` with the pages to forget: the backend has the key of the CDN, and calls it; shared secret |
| `infra/server/apply.mjs`, a script of the server | Internal | Reads the requests of the backend | One file in a shared folder, which makes systemd start the script: the names of the packages and what to do with them, the archives of other authors next to it, a question about new versions, or the switch of the automatic updates. The backend can only read the answers |
| npm registry | Third party | Called by the commands of the store | Search, versions, download and signature of the packages of `@moduler`; once a night, or when someone asks. Also the names that an archive cannot take |
| Command line: end of a deployment | Internal | Calls the storefront | `POST /api/store/prepare`, from the container of the storefront, which holds the shared secret |
| CDN: Cloudflare, Fastly or Amazon CloudFront | Third party, optional | Both | Passes the visitors on to Caddy, and keeps the pages. The backend asks its API to forget them; a token that can only do this |
| Admin | Internal | Calls us | One page, `/app`, which the core serves, then `/admin/*` from the operator's browser; session in an `HttpOnly` cookie after a password and a second factor (TOTP) on `/auth/*` |
| Storefront: addresses | Internal | Calls us | `GET /store/addresses/<kind>/<path>` when a page is built, to know what an address shows, or where an old one leads; shared secret |
| Stripe | Third party | Both | Payment Element in the browser (publishable key); Stripe API from the backend (secret key), including Connect for affiliate payouts; signed webhooks on `/hooks/payment/stripe`, disputes included |
| PayPal | Third party | Both | JS SDK buttons in the browser (client id); REST Orders API and Payouts from the backend (secret); verified webhooks on `/hooks/payment/paypal` |
| Supplier | Third party | Both | Supplier API through the module of the store (API key); callbacks on `/hooks/supplier`, with a signature or token |
| Email service | Third party | Called by us | Emails from the backend, by SMTP (user and password) or through a module of the store |
| S3 bucket | Third party, optional | Called by us and the browser | The pictures of the store, written by the backend (access key) and read by everybody |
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
| TB3 | Events and marketing tools and store backend | Meta and marketing webhooks receive events only with marketing consent (`Sinks`); the marketing tool only for people whose email the store has. A module states the consent it needs, and Moduler enforces it. Webhooks are HTTPS only, signed per endpoint, never sent to private or local addresses |
| TB4 | Payment providers and store backend | Card data never reaches the server. Webhook signatures verified; the cart completes once, whatever the number of webhooks. Payout and dispute webhooks go through the inbox |

| Rule | Why |
|---|---|
| Customers and affiliates have no password: a signed link in an email signs them in, once | Nothing to guess, leak or reset, and the email is verified |
| Only operators have a password: 12 characters at least, and no admin screen opens without a second factor | The admin reaches every customer's data |
| Every admin route belongs to an area that names the roles allowed; a route that is in none is for owners only | A new route stays closed until someone decides |
| The passwords, the sessions and the second factor of the operators are handled by better-auth, the tokens of the customers by jose; nobody can register | No home-made cryptography. An owner invites the operators |
| Failed sign-ins slow the next ones down, per address and per email, and never lock an account | Guessing takes too long, and nobody can keep an operator out on purpose |
| The text of a page of the admin is plain Markdown: neither HTML nor code | An operator who writes a page cannot run a script in the browser of a customer |
| Consent is checked by Moduler, not by the adapters | A new tool cannot forget it |
| A key of a module is encrypted in the database with a key of the environment; the admin shows only whether it is set, and only owners change it | A leaked database, backup or admin session gives no key |
| The secrets that the server needs to start are environment variables | They are never in a setting, which the browser may receive |
| The admin never controls the server: an owner who is signed in with their second factor leaves the names of official packages in a folder, and a command of the server checks their signature | New code runs with all the rights of the store |
| An archive of another author is read with limits, and checked before it is written: its files, its name, its dependencies and its variables. Its `scripts` are never run. An owner uploads it, and the log keeps its SHA-256 | Nobody signed it. The checks stop accidents and tricks at the installation, not a module that means harm: the operator has to trust its author |
| A module or a theme only names variables that start with its own name, and the containers receive no other one | A package cannot replace a secret of the store |
| The storefront receives the settings of a list, without costs, margins or promotion names | A new setting stays private until someone adds it to the list |
| A change asked with the cookie of an operator is refused when it comes from another site | A page elsewhere cannot use the session of an operator |
| Every change made in the admin is a row of `audit_log`, with the names of the fields and no value; the database refuses to change a log or an invoice | We can tell who changed what, and nobody can hide it |
| The delays of failed sign-ins are in the database, under a keyed hash. The rate limiter counts in Redis for one minute, under a keyed hash too, and an IPv6 network counts as one address | Several backends share one limit, and the address of a visitor is not readable on the disk. When Redis does not answer within half a second, the requests pass without this limit, so that the store keeps selling: the delays of the sign-ins and of the order lookups still protect them |
| The browser learns whether a variant is in stock, never how many are left | A competitor could follow the sales |
| Every value of a request goes to PostgreSQL as a parameter, never in the text of the statement. The size and the shape of each request are checked first | No request can change what a statement does |
| Logs hold no email, phone, address or payment data; the logger removes them | Logs are read and kept more widely than the database |

### Modules

#### Class

One folder of `packages/core/src/` for each feature. It has its tables, its rules and its routes, and the others only use what its `index.ts` gives: the linter refuses the rest.

| Folder | Role | Main classes |
|---|---|---|
| `catalog` | Products, variants, bundles, categories, safety information, approved claims, texts in each language; what the shop shows of them | `Products`, `Categories`, `CatalogTexts`, `Claims`, `ShopCatalog`, `CatalogImport`, `CatalogExport` |
| `prices` | Prices, sales, lowest price of the 30 days before | `Prices` |
| `stock` | What each place has, and what is promised to orders | `Stock` |
| `promotions` | Discounts, codes, single-use coupons | `Promotions` |
| `cart` | Carts and their totals: prices, discounts, shipping, VAT | `Carts`, `CartPricing`, `AccountCarts` |
| `checkout` | From a cart to an order, once; one-click buy; messages of the payment providers | `Checkout`, `OneClick`, `PaymentMessages` |
| `payments` | Payments, refunds and saved cards, whatever the provider | `Payments`, `PaymentAdapters`, `Refunds`, `SavedCards`, `FreeOrders` |
| `orders` | Orders, what is settled after them, their progress, cancellation, returns, withdrawal | `Orders`, `Settlement`, `OrderProgress`, `OrderChanges`, `Withdrawals`, `OrderDesk`, `OrderStatusPage`, `OrderEmails` |
| `supply` | Suppliers, what they sell, shipping methods and rates, orders handed off to them | `Suppliers`, `SupplierDesk`, `SupplierSync`, `SupplierOrders`, `SupplierGatewayRegistry`, `ManualSupplierAdapter`, `ShippingQuotes` |
| `disputes` | Payments contested at any provider | `Disputes` |
| `invoices` | Invoices, credit notes, VAT per country | `Invoices` |
| `subscriptions` | Subscriptions, renewals and their notices | `Subscriptions`, `SubscriptionRenewals`, `SubscriptionNotices` |
| `affiliates` | Creators, attribution, commissions, payouts | `Affiliates`, `Commissions`, `Payouts` |
| `customers` | Customers, their addresses, sign-in by email, removal | `Customers`, `SignIn`, `Contacts`, `CustomerRemoval` |
| `accounts` | Operators, their roles, sign-in, delays after failed attempts, logs | `Operators`, `SignInGuard`, `ActivityLog` |
| `privacy` | Consents, export and erasure of personal data, retention | `Consents`, `Privacy`, `Retention` |
| `reviews` | Invitations, reviews, photos, moderation | `Reviews` |
| `events` | What happened, told once to each tool; steps of the visitors | `Events`, `Deliveries`, `Sinks`, `Browsing` |
| `marketing` | Profiles, opt-outs, abandoned carts and other moments to write to someone | `MarketingProfiles`, `MarketingSink`, `Lifecycle` |
| `webhooks` | Outgoing webhooks, and incoming messages processed once | `WebhookEndpoints` |
| `emails` | Words written in the admin, the making and the sending of each email | `Emails`, `EmailComposer`, `EmailTexts`, `EmailDesk` |
| `alerts` | What the operators are told, in the admin and by email | `Alerts` |
| `pages`, `shop`, `media` | Pages and articles; texts and pictures of the theme; library of pictures | `Pages`, `ShopTexts`, `MediaLibrary` |
| `addresses` | Addresses of the products, the categories and the pages in each language, and the former ones | `Addresses` |
| `search` | Search of the admin in orders, customers and products | - |
| `reporting` | Unit economics and daily P&L | `Reports` |
| `settings` | What the operators choose: settings, regions, languages, theme | `SettingsStore`, `SettingsDesk`, `SetupDesk` |
| `modules`, `themes` | The modules and the themes that the store has, their accounts, their scripts, their installation from the admin | `ModuleRegistry`, `ModulesDesk`, `PackagesDesk`, `PackageScripts` |
| `transfer`, `commands` | Files to import and to export; the programs of a store, and its commands | `PictureFiles`, `CatalogCommands`, `PeopleCommands` |
| `platform` | What all of them stand on: database, transactions, queue, cache, files, limits, links, errors, logger. It knows no feature | `Changes`, `Queue`, `Cache`, `LocalFiles`, `BucketFiles`, `RateLimiter`, `Sessions`, `SignedLinks`, `Storefront`, `JsonLogger` |

`features.ts` is the one place that builds all these services, says what each kind of job does, and gives the schedule. `Core` opens a store, and builds the services again when a setting or a module changes. `app.ts` puts the routes together.

#### How an order is made

1. The browser opens a payment: `Checkout` computes the total of the cart again, and refuses when it is not the one that the page shows.
2. The provider accepts it. The browser says so, or a message of the provider does, or the job that reads the waiting payments every 10 minutes. Each one only asks to read the payment again.
3. **One transaction** writes the order, its lines, the stock it keeps, the use of its code, the commission, the supplier order, the event and the jobs. It calls no other server. A cart becomes one order at most, whoever comes first.
4. The jobs then take the money, issue the invoice, send the email and hand the order off, each one apart, and again until it works. An operator is alerted when one gives up.

When the order cannot be placed, because the last piece was sold meanwhile, nothing is written and the payment is given back.

#### Where a setting is

| Place | Content | Read by |
|---|---|---|
| Table `store_setting`, one row per setting | What an operator decides. `packages/config/src/settings.ts` has the schema, the defaults, and the checks between settings | Backend: `SettingsStore`; PostgreSQL tells every process that something changed. Storefront: `LiveConfig`, through `/store/config` |
| Table `store_setting`, row `setup` | Regions, languages and theme. The schema is in `packages/config/src/store-setup.ts` | The same |
| Table `store_module` | Which modules are on, with their settings and their encrypted keys | `ModuleRegistry`. The storefront receives only what a page needs of those in use |
| Table `supplier` | The suppliers and their accounts, with their encrypted keys | `Suppliers` |
| Environment | What the server needs before it can read the database: its addresses, Redis, the addresses of the store, the security keys | Both, at start |

`Environment` is what is known at start, `StoreState` what the database holds, and `StoreConfig` what the services receive of both. A setting has one place only. To add one, add it to the schema with a default, and its label to `@moduler/languages`: the admin page, the validation and the row in each store follow.

#### Modules and themes of a store

`local/modules/<family>-<name>/` and `local/themes/<name>/` hold source files that the store owns. The packages of Moduler are copied there. The folders are the only list: there is no file and no table of what is installed.

| Who | Reads |
|---|---|
| Backend | `loadModules` runs `index.ts` and `server.ts` of each module at start, `loadThemes` the emails and the texts of each theme. `PackageScripts` runs `install.ts` of each one at every deployment, and `remove.ts` when one goes, with its data or without |
| Storefront | Its build takes `browser.ts` of each module and every theme. The database says which ones a page uses, so turning a module on or changing the theme needs no build |
| Commands of the store | The version is in the `package.json` of the folder. npm gives the others, with the versions of Moduler that each one accepts. To know whether the store changed a folder, they compare it with the same version from npm; for one that came from an archive, with the hash in its `.archive.json` |
| Git | The themes and the modules that the store writes. What a command installs has a `.gitignore` of its own that leaves it out: a server keeps it through the updates and in its nightly backup |
| Database | `store_module`: which ones are on, their settings and their keys. The schema `module_<family>_<name>`: the tables that a module creates. Both stay after a removal, unless its data is deleted too |
| `local/.env` | The variables that the package names in its `.env.example`, if any. The commands copy them to `local/state/modules.env` and `local/state/themes.env`, which the containers read |
| Caddy | The networks and the header of the CDN, from the `visitors.json` of its module. The commands write them in `local/state/visitors.env` |

A removal goes in this order: the new version of the store starts without the package, then the image of the version before runs `remove.ts`, because it is the last one that has it. So a build that fails deletes nothing.

#### One name per feature

A feature that a store can have or not, such as subscriptions, affiliates or reviews, has one plural name, used everywhere:

| Where | Content | Example |
|---|---|---|
| `packages/core/src/<name>/` | Its tables, its rules, its jobs and its routes, for the shop and for the admin | `core/src/subscriptions/` |
| `packages/core/admin/src/<area>/` | Its page in the admin, in the area of the menu where an operator looks for it | `admin/src/customers/subscriptions-page.tsx` |
| `/store/<name>`, `/admin/<name>` | Its addresses. What is about one product is under `products/:id/`, and the signed-in space of affiliates is `affiliate-portal` | `/store/subscriptions` |
| `packages/storefront/src/<name>/` | Its pages in the storefront | `storefront/src/subscriptions/` |
| `flags.<name>` and `<name>` in the settings | Its switch and its settings | `flags.subscriptions`, `subscriptions` |

The tables and the routes of a feature are in its folder. Only the list of all tables, `tables.ts`, and the migrations are for the whole store.

### Packages

| Package | Use |
|---|---|
| Hono | HTTP routes of the core |
| Kysely, pg | Statements to PostgreSQL, whose types follow the tables |
| pg-boss | Queue of the jobs and schedule, in PostgreSQL: a job is written in the same transaction as what it follows |
| better-auth | Password, session and second factor of the operators, on our own tables |
| jose | Sessions of the customers and of the affiliates |
| aws4fetch | Files in an S3 bucket |
| Stripe SDK | Payments, saved cards and payouts, in `module-payment-stripe`; PayPal is called directly |
| React Router, Radix, Tailwind, Vite | The admin |
| uqr | The code to scan of the second factor |
| `Intl` of JavaScript | Plural rules, dates, amounts and language names, without a library |
| Next.js, React | Storefront package and themes |
| next-mdx-remote | Pages of the storefront: plain Markdown from the admin, with the products and the settings a page may show |
| react-markdown, remark-gfm | Preview of a page in the admin |
| PDFKit, DejaVu fonts | Invoices and packing slips in PDF |
| Zod | Validates the settings and incoming requests; its schemas also give the forms of the settings and of the modules |
| Nodemailer | Sends the emails by SMTP, in `module-email-smtp` |
| sharp | Re-encodes the pictures of reviews and of the media library, which removes their metadata |
| PostgreSQL | Store data |
| Redis, ioredis | The cache of the catalog, and the counts of the rate limiter. A server needs it; in development, a store also runs without it |
| Vitest | Tests |
| Playwright, axe, Lighthouse | Test purchase, accessibility and performance budgets of the template |
| TypeDoc | Documentation site and API reference |

### Patterns

| Pattern | Where | Why |
|---|---|---|
| Port + Strategy | `SupplierGateway`, `TransactionalMailer`, `MarketingGateway`, `EventSink`, `Tracker`, `PaymentAdapter`, `CardPort`, `AffiliatePayoutGateway`, `ContentDeliveryNetwork` | A store changes its supplier, email, marketing, analytics or payment service with one module and one choice, without a Moduler release |
| Descriptor + Factory | `defineModule`, `defineServer`, `ModuleRegistry` | One definition gives the form, the secrets, the consent and the security policy of a service, so that neither the core nor the storefront package knows any service; the registry builds the adapter of each module in use, and again when its account changes |
| Factory | `SupplierGatewayRegistry`, `PaymentAdapters` | One adapter for each supplier of the database, and for each payment that is turned on |
| Null object | `NO_ADAPTERS`, suppliers `own` and `manual` | A family without any module has an adapter that does nothing, so no service asks whether there is one. A store that ships by itself, or by hand, goes through the same checkout and the same order pages as one with a supplier |
| Anti-corruption layer | `SupplierOrderSnapshot`, `StatusMap` | Translates supplier status codes to Moduler's stages, so no service or customer page depends on a supplier string; the raw status is kept for operators only |
| Strategy + Decorator | `ShippingPricePolicy`, `FreeOverThresholdPolicy` | Lets each store price shipping its own way and keeps supplier cost separate from the customer price |
| Read model | `ShippingQuotes`, `SupplierSync` | Checkout reads only local rates, so a supplier outage never stops a payment |
| Adapter | The `server.ts` of each module | Isolates third-party APIs |
| State machine | `Payments`, `PaymentStatus` | A provider says where a payment is, and the core alone decides what follows: a late message, or one that comes twice, changes nothing |
| Unit of work | `Changes` | Each change of the store is one transaction, which also collects what the cache must forget. A service joins the transaction that it receives |
| Transactional outbox + Observer | `Events`, `Deliveries`, `EventSink` | An event is written with what it tells, so none is lost; it goes to every tool, with an id that lets the tool drop a repeat |
| Inbox | `isFirstTime` in `webhooks/inbound.ts` | Suppliers and payout providers may send a webhook twice; each one is recorded and processed once |
| Single gate | `Sinks` | Every event passes there, and is kept from each tool whose purpose the person did not accept |
| Idempotent job | Capture, invoice, hand-off, refund, returns, payouts, renewals | Each step is safe to repeat and a job repeats what is not finished, written with the order, so a crash or an outage at a supplier or a bank needs no rollback across systems |
| Backend for frontend | `StoreApi` | The browser never holds a key or a session token, and the backend is not on the public internet except for webhooks and the admin |
| Port + fakes | `Prompter`, `Runner` in the commands of the store | The same deployment asks a person or reads variables, and its tests need neither a terminal nor Docker |
| Composition root | `features.ts`, `StoreConfig` | Single entry point for the settings and the adapters. What is known at start is checked at start, and a changed setting is checked before it is saved |
| Mailbox | `PackagesDesk` in the core, `Applier` in the commands of the store | The backend writes a request, a script outside of the containers does it, then stops: the backend has no right on the server |
| Command object | `commandSchema` and `runCommand` in the core, `Backend` in the commands of the store | The commands of a store send one checked object to the backend, on a computer or in a container. The rules on products, pages and accounts are in the core, once |
| Contract | `Theme` and `defineTheme` in the storefront package | The storefront package prepares what a page needs, the theme draws it: each one changes without the other |
| Append-only table | `audit_log`, `auth_log`, `invoice` | A trigger of the database refuses an update, whatever the code does |
| Tagged cache | `cache-tags.ts` and `Catalog` in the storefront package, `Cache` and `touch` in the core | A changed product refreshes what shows it. A list has the tag of all lists, because Next asks for the tags before the answer: it cannot name the products in it |
| Last known good copy | `Backend` of the storefront package | It keeps the last 200 answers about the settings and the catalog, so that pages still open while the backend restarts |

## Structure

```
moduler-core/
  .github/workflows/       CI: lint, types, tests, audit, docs, release
  .changeset/              pending version bumps and changelogs
  packages/
    config/                @moduler/config: StoreConfig, settings, setup and event schemas (Zod), the definition of a module and of the content of a theme, ports for suppliers, emails, marketing, events, trackers and payments, status map
    languages/             @moduler/languages: texts of the interface, emails and admin, one folder per language
    core/                  @moduler/core, the backend
      src/
        <feature>/         one folder per feature above: tables.ts, its services, routes.ts, and index.ts for the others
        platform/          what they stand on: database, transactions, queue, cache, files, limits, errors, logger
        migrations/        the schema of the database, and its changes
        commands/          the programs of a store: serve, prepare, setup, operator, command
        tables.ts          every table, with its types
        features.ts        builds the services, names the jobs and the schedule
        app.ts             puts the routes together: /store, /hooks, /auth, /admin, /app, /static, /health
        core.ts            opens a store, and follows its settings
        testing.ts         what the tests of other packages need
      admin/               the admin (React + Vite), built into the package and served at /app
        src/shell/         menu, search, alerts
        src/ui/            components, forms, calls to the API and texts, for every page
        src/<area>/        the pages, by area of the menu: orders, catalog, customers, offers, content, marketing, results, configuration, account
    core-testkit/          @moduler/core-testkit, a whole store for the tests of a module; and the tests of the core over HTTP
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
        remove.ts          undoes it when the module goes, with its data or without
      visitors.json        for a CDN: how to know the address of a visitor behind it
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
    core/                  starts the core with the modules and the themes of `local/`: `node src/main.ts <program>`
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
core-testkit  -> core, config, languages; the sandboxes
module-marketing-dittofeed -> languages
languages        -> config
<family>-testkit -> config; the sandbox of the family in its tests
theme-testkit    -> config; the storefront package and the React of the store it checks
store-testkit    -> config; the core of the store it fills
module-*         -> config; the testkit of the family, in its tests
cli of a store   -> nothing of Moduler: a server runs it without a build and without the rest of the store
```

The ports are in `@moduler/config`, and those of the browser in its entry `browser`, so that a module depends on neither the core nor the storefront package.
