import { type EventSink, hasFeature, isFeature, type StoreConfig } from "@moduler/contracts";
import type { Kysely } from "kysely";
import { ActivityLog, LinkSignIn, Operators, SignInGuard } from "./accounts/index.js";
import { Addresses } from "./addresses/index.js";
import { Alerts } from "./alerts/index.js";
import { AccountCarts, CartPricing, Carts } from "./cart/index.js";
import { CatalogTexts, Categories, Claims, Products, ShopCatalog } from "./catalog/index.js";
import { Checkout, followPayment, OneClick, PaymentMessages } from "./checkout/index.js";
import { Contacts, CustomerRemoval, Customers } from "./customers/index.js";
import { Disputes } from "./disputes/index.js";
import {
  EmailCatalog,
  EmailComposer,
  EmailDesk,
  Emails,
  EmailTexts,
  sendEmail,
} from "./emails/index.js";
import { NO_MAILER } from "./emails/no-mailer.js";
import type { Environment } from "./environment.js";
import { Browsing, deliverEvent, Deliveries, Events, Sinks } from "./events/index.js";
import { Invoices } from "./invoices/index.js";
import {
  buildFeature,
  type CoreServices,
  featureAccess,
  Hooks,
  type InstalledFeature,
  Kinds,
} from "./kernel/index.js";
import {
  Lifecycle,
  MarketingProfiles,
  MarketingSink,
  MarketingTools,
  syncProfile,
} from "./marketing/index.js";
import { MediaLibrary } from "./media/index.js";
import {
  Connectors,
  Edges,
  type ModuleRegistry,
  ModulesDesk,
  PackagesDesk,
  PackageScripts,
} from "./modules/index.js";
import {
  documentsFor,
  Fulfilments,
  issueInvoices,
  OrderChanges,
  OrderDesk,
  OrderEmails,
  Orders,
  OrderStatusPage,
  settleOrder,
  Settlement,
  Withdrawals,
} from "./orders/index.js";
import { addSamplePages, Pages } from "./pages/index.js";
import {
  PaymentAdapters,
  Payments,
  Refunds,
  releasePayment,
  SavedCards,
  sendRefund,
} from "./payments/index.js";
import type { Cache } from "./platform/cache.js";
import { type Changes, expireTags } from "./platform/changes.js";
import { hashToken } from "./platform/crypto.js";
import { deleteFiles, type FileStore } from "./platform/files.js";
import { SignedLinks } from "./platform/links.js";
import type { JsonLogger } from "./platform/logger.js";
import { type JobHandler, jobOf, type Queue, type Task } from "./platform/queue.js";
import { runEach } from "./platform/run-each.js";
import type { RateLimiter } from "./platform/rate-limit.js";
import { Sessions } from "./platform/sessions.js";
import { Storefront } from "./platform/storefront.js";
import { Prices, turnSale } from "./prices/index.js";
import { Consents, Privacy, Retention } from "./privacy/index.js";
import { SettingsDesk, type SettingsStore, SetupDesk, type StoreState } from "./settings/index.js";
import { ShopTexts } from "./shop/index.js";
import type { Tables } from "./tables.js";
import { CATEGORIES, LISTS, PAGES, productsIn } from "./tags/index.js";
import { chooseTheme, type StoreTheme } from "./themes/index.js";
import { signedPost, WebhookEndpoints } from "./webhooks/index.js";

/** What every feature relies on. It lives as long as the process. */
export interface Platform {
  environment: Environment;
  db: Kysely<Tables>;
  logger: JsonLogger;
  cache: Cache;
  queue: Queue;
  changes: Changes;
  files: FileStore;
  limiter: RateLimiter;
  registry: ModuleRegistry;
  /** The features that are in `local/modules/`. */
  installed: readonly InstalledFeature[];
  themes: Readonly<Record<string, StoreTheme>>;
  settings: SettingsStore;
  /** The services of the moment, for what runs after a change of the settings. */
  features: () => Features;
}

export type Features = ReturnType<typeof buildFeatures>;

/**
 * Build the services of the store. It costs nothing: they are built again when a setting changes.
 *
 * @param platform What they rely on.
 * @param state What the operators decided.
 * @returns The services, by name.
 */
export function buildFeatures(platform: Platform, state: StoreState) {
  const { environment, db, logger, changes, queue, registry, themes } = platform;
  const {
    base,
    config,
  }: { base: ReturnType<ModuleRegistry["config"]>["base"]; config: StoreConfig } =
    registry.config(state);
  const store = { state, config };
  const { adminUrl } = environment;
  const theme = chooseTheme(themes, config.theme);
  const storefront = new Storefront({
    url: environment.storefrontUrl,
    secret: environment.storefrontSecret,
    logger,
  });
  const refreshShop = () => storefront.refresh("settings");
  /** The core tells it what happens, and never knows which features listen. */
  const hooks = new Hooks();
  /** What it sells. The same: it asks each kind of product, and names none. */
  const kinds = new Kinds();

  const links = new SignedLinks(config, environment.keys.signing);
  const sessions = new Sessions(environment.keys.signing);
  const logs = new ActivityLog({ db, logger });
  const guard = new SignInGuard({ db, secret: environment.keys.signing });

  const invoices = new Invoices({ db, changes, config });
  const catalog = new EmailCatalog(platform.installed.flatMap(({ server }) => server.emails ?? []));
  const composer = new EmailComposer(config, theme.emailLayout, catalog);
  const emailTexts = new EmailTexts(db, changes);
  const emails = new Emails({
    db,
    queue,
    texts: emailTexts,
    composer,
    mailer: Object.values(registry.buildAll("email", store))[0] ?? NO_MAILER,
    config,
    attach: (_template, data) => documentsFor(invoices, data),
  });
  const alerts = new Alerts({ db, emails, logger, config });
  const operators = new Operators({ db, changes, emails, environment, config });
  const customers = new Customers({ db, changes, sessions, hooks, config });
  const signIn = new LinkSignIn({
    ...{ db, changes, emails, links, sessions, guard, logs, config },
  });

  const { files } = platform;
  const media = new MediaLibrary({ db, files });
  const prices = new Prices({ db, changes, queue, config });
  const addresses = new Addresses({ db, changes, config });
  const catalogTexts = new CatalogTexts({ addresses, config });
  const shopCatalog = new ShopCatalog({
    ...{ db, cache: platform.cache, addresses, prices, hooks, kinds, config },
  });
  const pricing = new CartPricing({ db, kinds, hooks, config });
  const carts = new Carts({ db, changes, pricing, hooks, kinds, config });
  const accountCarts = new AccountCarts({ changes, pricing, kinds, config });
  const products = new Products({
    ...{ db, changes, addresses, texts: catalogTexts, prices, kinds, hooks, config },
  });
  const pages = new Pages({ db, changes, addresses, media, config });

  const orders = new Orders({ db, links });
  const consents = new Consents({ db, config });
  const contacts = new Contacts(db);
  const post = signedPost(environment.keys.encryption);
  const tools = registry.buildAll("marketing", { ...store, contacts });
  const marketing = new MarketingTools(Object.values(tools));
  const known = registry.events();
  /** Who hears of the events. The features join them once they are built. */
  const listeners: Record<string, EventSink> = {
    email: new OrderEmails({ db, emails, orders, kinds, links, config }),
    ...registry.buildAll("analytics", { ...store, contacts }),
    ...Object.fromEntries(
      Object.entries(tools).map(([name, tool]) => [
        `marketing:${name}`,
        new MarketingSink({ db, tool, contacts, links, hooks, config }),
      ]),
    ),
  };
  const sinks = new Sinks({ sinks: listeners, consents, contacts, post });
  const events = new Events({ db, changes, queue, sinks, schemas: known.schemas });
  const browsing = new Browsing(db);
  const profiles = new MarketingProfiles({ db, changes, queue, customers, marketing, events });

  const adapters = new PaymentAdapters(registry, store);
  const payments = new Payments({ db, changes, queue, adapters, links, config });
  const refunds = new Refunds({
    ...{ db, changes, queue, adapters, alerts, config },
    onDone: (transaction, refund) => orderChanges.onRefunded(transaction, refund),
  });
  const cards = new SavedCards({ db, adapters });

  const fulfilments = new Fulfilments({ db, kinds, events, hooks, config });
  const orderChanges: OrderChanges = new OrderChanges({
    ...{ db, changes, queue, orders, fulfilments, kinds, refunds, hooks, events },
  });
  const settlement = new Settlement({
    ...{ db, changes, queue, orders, payments, refunds, kinds, invoices, alerts },
  });
  const orderStatus = new OrderStatusPage({ db, orders, links, invoices, fulfilments, kinds });
  const disputes = new Disputes({
    ...{ db, changes, payments, adapters, hooks, orderChanges, alerts, config },
  });

  const customerRemoval = new CustomerRemoval({ db, changes, customers, hooks, cards });
  const privacy = new Privacy({
    ...{ db, changes, marketing, emails, links, consents, customers, carts, events },
    ...{ hooks, logs, orders, config },
    removal: customerRemoval,
    signingSecret: environment.keys.signing,
  });
  const checkout = new Checkout({
    ...{ db, changes, queue, carts, customers, adapters, payments, orders, fulfilments },
    ...{ hooks, kinds, events, logger, config },
  });

  const core: CoreServices = {
    ...{ db, changes, queue, logger, files, config, links, events, emails, alerts, sessions },
    ...{ consents, products, customers, carts, accountCarts, cards, payments, adapters },
    ...{ checkout, orders, fulfilments, orderChanges, hooks },
    connectors: new Connectors(registry, store),
  };
  const installed = new Map(
    platform.installed.map((feature) => {
      const isActive = hasFeature(config, feature.folder);
      const settings = registry.settingsOf(state, feature.module);
      return [feature.folder, buildFeature(feature, core, { isActive, settings })] as const;
    }),
  );
  kinds.use(
    platform.installed.flatMap(({ folder, module: { definition } }) => {
      const { name, isActive, scope, parts } = installed.get(folder)!;
      const { productKind: about, title } = definition;
      if (!about || !parts.products) return [];
      return [{ ...{ name, title, isActive, scope, about }, kind: parts.products }];
    }),
  );
  const active = config.modules.filter(isFeature);
  hooks.use(
    [...installed.values()],
    hashToken(JSON.stringify([active, state.modules])).slice(0, 12),
  );
  for (const { name, isActive, parts } of installed.values()) {
    if (isActive && parts.sink) listeners[`feature:${name}`] = parts.sink;
  }

  return {
    ...{ db, environment, state, base, config, logger, storefront, limiter: platform.limiter },
    /** The feature modules, by folder, and who may use the admin of each one. */
    ...{
      installed,
      access: featureAccess(platform.installed),
      hooks,
      kinds,
      files,
      eventNames: known,
    },
    ...{ links, sessions, logs, guard, operators, customers, customerRemoval, signIn, consents },
    ...{ media, prices, addresses, catalogTexts, shopCatalog, products, pages },
    ...{ browsing, profiles, privacy },
    ...{ pricing, carts },
    ...{ alerts, emails, invoices, events, adapters, payments, refunds, cards },
    ...{ orders, fulfilments, orderChanges, settlement, orderStatus, disputes },
    checkout,
    claims: new Claims({ db, changes }),
    categories: new Categories({ db, changes, texts: catalogTexts, addresses, config }),
    orderDesk: new OrderDesk({ db, orders, fulfilments }),
    withdrawals: new Withdrawals({
      ...{ db, changes, orders, orderChanges, fulfilments, kinds, links, events, alerts, logger },
    }),
    oneClick: new OneClick({ db, accountCarts, customers, cards, checkout, config }),
    paymentMessages: new PaymentMessages({
      ...{ changes, queue, adapters, payments, refunds, disputes, hooks },
    }),
    deliveries: new Deliveries({ db, changes, queue, sinks, alerts, config }),
    webhookEndpoints: new WebhookEndpoints({
      ...{ db, encryptionKey: environment.keys.encryption, post, operations: known.operations },
    }),
    emailDesk: new EmailDesk({ db, store: emailTexts, catalog, composer, emails, config }),
    settings: new SettingsDesk({
      ...{ state, store: platform.settings, base, config, prices, refreshShop, logger },
    }),
    setup: new SetupDesk({
      ...{ db, state, store: platform.settings, registry, themes, prices, refreshShop, logger },
      // With the services that know the new setup.
      applySetup: (): Promise<void> => platform.features().prepare(),
    }),
    modules: new ModulesDesk({
      ...{ registry, store: platform.settings, db, state, hooks, refreshShop, adminUrl, logger },
    }),
    packageScripts: new PackageScripts({ registry, themes, settings: platform.settings, state }),
    packages: new PackagesDesk({
      folder: environment.applyFolder,
      used: [...registry.activeFolders(state), `local/themes/${config.theme}`],
      alerts,
    }),
    shopTexts: new ShopTexts({ db, changes, media, config, content: theme.content }),
    cdn: new Edges(Object.values(registry.buildAll("cdn", store))),
    lifecycle: new Lifecycle({
      ...{ db, carts, events, orders, consents, hooks, config },
    }),
    retention: new Retention({
      ...{ db, changes, events, browsing, emails, consents, privacy, hooks, carts },
      ...{ payments, customers, alerts, logs, guard, operators, logger, config },
    }),
    /** Gives the store what it cannot sell without. It can be done any number of times. */
    prepare: async (): Promise<void> => {
      await addSamplePages(pages, config, registry.active(config));
      await runEach(
        [...installed.values()].flatMap(({ isActive, parts }) =>
          isActive && parts.prepare ? [() => parts.prepare!()] : [],
        ),
      );
    },
    expire: async (tags: string[]) => {
      const kept = platform.cache.expire(tags);
      // The storefront refreshes even while Redis is away. A failure is told after it.
      await kept.catch(() => undefined);
      if (tags.includes(PAGES)) await storefront.refresh("pages");
      const isCatalog = [LISTS, CATEGORIES].some((tag) => tags.includes(tag));
      if (isCatalog || productsIn(tags).length > 0) {
        await storefront.refresh("catalog", await shopCatalog.changed(tags));
      }
      await kept;
    },
  };
}

/**
 * Say what the jobs do.
 *
 * @param features The services.
 * @returns One entry per kind of job.
 */
export function jobHandlers(features: Features): JobHandler[] {
  const { emails, expire, prices, deliveries, payments, refunds, checkout } = features;
  const { settlement } = features;
  return [
    {
      kind: expireTags,
      run: (all) => expire([...new Set((all as { tags: string[] }[]).flatMap(({ tags }) => tags))]),
    },
    jobOf(turnSale, ({ id }) => prices.turn(id)),
    jobOf(
      sendEmail,
      ({ id }) => emails.deliver(id),
      ({ id }, error) => emails.giveUp(id, error),
    ),
    jobOf(
      deliverEvent,
      ({ id }) => deliveries.deliver(id),
      ({ id }) => deliveries.giveUp(id),
    ),
    jobOf(releasePayment, ({ id }) => payments.release(id)),
    jobOf(followPayment, ({ id }) => checkout.follow(id)),
    jobOf(
      settleOrder,
      ({ id }) => settlement.settle(id),
      ({ id }) => settlement.giveUp(id),
    ),
    jobOf(
      issueInvoices,
      ({ id }) => settlement.invoice(id),
      ({ id }) => settlement.invoiceNotIssued(id),
    ),
    jobOf(
      sendRefund,
      ({ id }) => refunds.send(id),
      ({ id }, error) => refunds.giveUp(id, error),
    ),
    jobOf(syncProfile, ({ customer_id: id, is_choice }) => features.profiles.sync(id, is_choice)),
    jobOf(deleteFiles, ({ keys }) => features.files.remove(keys)),
    // Also those of a feature that was turned off: what it had started ends well.
    ...[...features.installed.values()].flatMap(({ parts }) => parts.jobs ?? []),
  ];
}

/**
 * Say what comes back at a time of the day.
 *
 * @param features The services.
 * @returns The tasks.
 */
export function tasksOf(features: Features): Task[] {
  const { packages, disputes, checkout, settlement, lifecycle, profiles } = features;
  const { suppressAfterDays } = features.config.lifecycle;
  return [
    { name: "follow-payments", cron: "*/10 * * * *", run: () => checkout.followAll() },
    { name: "remind-carts", cron: "*/10 * * * *", run: () => lifecycle.abandonedCarts() },
    { name: "follow-settlements", cron: "5-59/10 * * * *", run: () => settlement.followAll() },
    { name: "sync-opt-outs", cron: "15 * * * *", run: () => profiles.syncOptOuts() },
    { name: "follow-customers", cron: "35 * * * *", run: () => lifecycle.run() },
    { name: "alert-failed-updates", cron: "40 * * * *", run: () => packages.alertFailure() },
    { name: "delete-old-data", cron: "30 2 * * *", run: () => features.retention.run() },
    { name: "count-best-sellers", cron: "50 2 * * *", run: () => features.products.countSold() },
    {
      name: "suppress-unengaged",
      cron: "0 5 * * 1",
      run: () => profiles.suppressUnengaged(suppressAfterDays),
    },
    { name: "remind-disputes", cron: "0 7 * * *", run: () => disputes.remind() },
    ...[...features.installed.values()].flatMap(({ isActive, parts }) =>
      isActive ? (parts.tasks ?? []) : [],
    ),
  ];
}
