import type { ContactResolver, EventSink, StoreConfig } from "@moduler/config";
import type { Kysely } from "kysely";
import { ActivityLog, Operators, SignInGuard } from "./accounts/index.js";
import { Addresses } from "./addresses/index.js";
import { Affiliates, Commissions, Payouts, sendPayout } from "./affiliates/index.js";
import { Alerts } from "./alerts/index.js";
import { AccountCarts, CartPricing, Carts } from "./cart/index.js";
import { CatalogTexts, Categories, Claims, Products, ShopCatalog } from "./catalog/index.js";
import { Checkout, followPayment, OneClick, PaymentMessages } from "./checkout/index.js";
import { Contacts, CustomerRemoval, Customers, SignIn } from "./customers/index.js";
import { Disputes } from "./disputes/index.js";
import { EmailComposer, EmailDesk, Emails, EmailTexts, sendEmail } from "./emails/index.js";
import type { Environment } from "./environment.js";
import { Browsing, deliverEvent, Deliveries, Events, Sinks } from "./events/index.js";
import { Invoices } from "./invoices/index.js";
import { Lifecycle, MarketingProfiles, MarketingSink, syncProfile } from "./marketing/index.js";
import { MediaLibrary } from "./media/index.js";
import { type ModuleRegistry, ModulesDesk, PackagesDesk, PackageScripts } from "./modules/index.js";
import {
  documentsFor,
  handOff,
  issueInvoices,
  openReturn,
  OrderChanges,
  OrderDesk,
  OrderEmails,
  OrderProgress,
  Orders,
  OrderStatusPage,
  readProgress,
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
import type { FileStore } from "./platform/files.js";
import { SignedLinks } from "./platform/links.js";
import type { JsonLogger } from "./platform/logger.js";
import type { JobHandler, JobKind, Queue, Task } from "./platform/queue.js";
import type { RateLimiter } from "./platform/rate-limit.js";
import { Sessions } from "./platform/sessions.js";
import { Storefront } from "./platform/storefront.js";
import { Prices, turnSale } from "./prices/index.js";
import { Consents, Privacy, Retention } from "./privacy/index.js";
import { Promotions } from "./promotions/index.js";
import { Reports } from "./reporting/index.js";
import { Reviews } from "./reviews/index.js";
import { SettingsDesk, type SettingsStore, SetupDesk, type StoreState } from "./settings/index.js";
import { ShopTexts } from "./shop/index.js";
import { Stock } from "./stock/index.js";
import {
  announceRenewal,
  chargeRenewal,
  SubscriptionNotices,
  SubscriptionRenewals,
  Subscriptions,
} from "./subscriptions/index.js";
import {
  hasOwnRates,
  ShippingQuotes,
  SupplierDesk,
  type SupplierGatewayRegistry,
  SupplierOrders,
  Suppliers,
  SupplierSync,
} from "./supply/index.js";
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
  gateways: SupplierGatewayRegistry;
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
  const { environment, db, logger, changes, queue, registry, themes, gateways } = platform;
  const {
    base,
    config,
  }: { base: ReturnType<ModuleRegistry["config"]>["base"]; config: StoreConfig } =
    registry.config(state);
  const store = { state, config };
  gateways.use(store);
  const { adminUrl } = environment;
  const theme = chooseTheme(themes, config.theme);
  const storefront = new Storefront({
    url: environment.storefrontUrl,
    secret: environment.storefrontSecret,
    logger,
  });
  const refreshShop = () => storefront.refresh("settings");

  const links = new SignedLinks(config, environment.keys.signing);
  const sessions = new Sessions(environment.keys.signing);
  const logs = new ActivityLog({ db, logger });
  const guard = new SignInGuard({ db, secret: environment.keys.signing });

  const invoices = new Invoices({ db, changes, config });
  const composer = new EmailComposer(config, theme.emailLayout);
  const emailTexts = new EmailTexts(db, changes);
  const emails = new Emails({
    db,
    queue,
    texts: emailTexts,
    composer,
    mailer: registry.buildActive("email", store),
    config,
    attach: (_template, data) => documentsFor(invoices, data),
  });
  const alerts = new Alerts({ db, emails, logger, config });
  const operators = new Operators({ db, changes, emails, environment, config });
  const customers = new Customers({ db, changes, sessions });
  const signIn = new SignIn({
    db,
    changes,
    customers,
    emails,
    links,
    sessions,
    guard,
    logs,
    config,
  });

  const { files } = platform;
  const media = new MediaLibrary({ db, files });
  const stock = new Stock({ db, changes });
  const prices = new Prices({ db, changes, queue });
  const addresses = new Addresses({ db, changes, config });
  const catalogTexts = new CatalogTexts({ addresses, config });
  const shopCatalog = new ShopCatalog({ db, cache: platform.cache, addresses, prices, config });
  const quotes = new ShippingQuotes({ db, config });
  const pricing = new CartPricing({ db, quotes, config });
  const carts = new Carts({ db, changes, pricing, config });
  const accountCarts = new AccountCarts({ changes, pricing, config });
  const promotions = new Promotions({ db, changes });
  const pages = new Pages({ db, changes, addresses, media, config });
  const reviews = new Reviews({ db, changes, files });

  const reports = new Reports({ db, quotes, alerts, registry, config });
  const suppliers = new Suppliers({ db, changes, gateways });
  const supplierOrders = new SupplierOrders({ db, suppliers });
  const supplierSync = new SupplierSync({
    ...{ db, changes, suppliers, stock, alerts, config },
    checkMargins: (variantIds) => reports.checkMargins(variantIds),
  });

  const orders = new Orders({ db, links });
  const consents = new Consents({ db, config });
  const contacts = new Contacts(db);
  const post = signedPost(environment.keys.encryption);
  const marketing = registry.buildActive("marketing", store);
  const sinks = new Sinks({
    sinks: {
      email: new OrderEmails({ db, emails, orders, links, config }),
      marketing: new MarketingSink({ marketing, contacts, links, reviews, config }),
      ...analyticsOf(registry, { ...store, contacts }),
    },
    ...{ consents, contacts, post },
  });
  const events = new Events({ db, changes, queue, sinks });
  const browsing = new Browsing(db);
  const profiles = new MarketingProfiles({ db, changes, queue, customers, marketing, events });

  const adapters = new PaymentAdapters(registry, store);
  const payments = new Payments({ db, changes, queue, adapters, links, config });
  const refunds = new Refunds({
    ...{ db, changes, queue, adapters, alerts, config },
    onDone: (transaction, refund) => orderChanges.onRefunded(transaction, refund),
  });
  const cards = new SavedCards({ db, adapters });
  const commissions = new Commissions({ db, changes });
  const payouts = new Payouts({
    ...{ db, changes, queue, adapters, emails, alerts, links, logger, config },
  });

  const progress = new OrderProgress({
    ...{ db, changes, queue, orders, suppliers, supplierOrders, stock, commissions, events },
    ...{ alerts, logger, config },
  });
  const orderChanges: OrderChanges = new OrderChanges({
    ...{ db, changes, queue, orders, supplierOrders, progress, refunds, promotions, stock },
    ...{ commissions, events, alerts },
  });
  const settlement = new Settlement({
    ...{ db, changes, queue, orders, payments, refunds, supplierOrders, invoices, alerts },
  });
  const orderStatus = new OrderStatusPage({ db, orders, links, invoices, config });
  const disputes = new Disputes({
    ...{ db, changes, payments, adapters, commissions, orderChanges, alerts, config },
  });

  const notices = new SubscriptionNotices({ emails, links, config });
  const subscriptions = new Subscriptions({
    ...{ db, changes, customers, accountCarts, cards, events, notices, config },
  });
  const renewals = new SubscriptionRenewals({
    ...{ db, changes, queue, subscriptions, notices, accountCarts, payments, cards, events },
    ...{ alerts, config },
    checkout: () => checkout,
  });
  const customerRemoval = new CustomerRemoval({ db, changes, customers, subscriptions, cards });
  const privacy = new Privacy({
    ...{ db, changes, marketing, emails, links, alerts, consents, customers, carts, events },
    ...{ promotions, reviews, logs, orders, config },
    removal: customerRemoval,
    signingSecret: environment.keys.signing,
  });
  const checkout: Checkout = new Checkout({
    ...{ db, changes, queue, carts, customers, adapters, payments, orders, supplierOrders },
    ...{ promotions, commissions, stock, events, logger, config },
    onPlaced: async (transaction, placement) => {
      await subscriptions.start(transaction, placement);
      await renewals.onPlaced(transaction, placement);
    },
  });

  return {
    ...{ db, environment, state, base, config, logger, storefront, limiter: platform.limiter },
    ...{ links, sessions, logs, guard, operators, customers, customerRemoval, signIn, consents },
    ...{ media, stock, prices, addresses, catalogTexts, shopCatalog, promotions, pages, reviews },
    ...{ browsing, profiles, privacy },
    ...{ quotes, pricing, carts, reports, suppliers, supplierSync },
    ...{ alerts, emails, invoices, events, adapters, payments, refunds, cards, commissions },
    ...{ orders, progress, orderChanges, settlement, orderStatus, disputes },
    ...{ payouts, subscriptions, renewals, checkout },
    products: new Products({ db, changes, addresses, texts: catalogTexts, prices, stock, config }),
    claims: new Claims({ db, changes }),
    categories: new Categories({ db, changes, texts: catalogTexts, addresses, config }),
    affiliates: new Affiliates({ db, changes, payouts, links, config }),
    supplierDesk: new SupplierDesk({ db, gateways, suppliers, sync: supplierSync, config }),
    orderDesk: new OrderDesk({ db, orders }),
    withdrawals: new Withdrawals({
      ...{ db, changes, orders, orderChanges, status: orderStatus, links, events, alerts, logger },
    }),
    oneClick: new OneClick({ db, accountCarts, customers, cards, checkout, config }),
    paymentMessages: new PaymentMessages({
      ...{ changes, queue, adapters, payments, refunds, disputes },
    }),
    deliveries: new Deliveries({ db, changes, queue, sinks, alerts, config }),
    webhookEndpoints: new WebhookEndpoints({
      ...{ db, encryptionKey: environment.keys.encryption, post },
    }),
    emailDesk: new EmailDesk({ db, store: emailTexts, composer, emails, config }),
    settings: new SettingsDesk({ state, store: platform.settings, base, refreshShop, logger }),
    setup: new SetupDesk({
      ...{ db, state, store: platform.settings, registry, themes, refreshShop, logger },
      // With the services that know the new setup.
      applySetup: (): Promise<void> => platform.features().prepare(),
    }),
    modules: new ModulesDesk({
      ...{ registry, store: platform.settings, db, state, refreshShop, adminUrl, logger },
    }),
    packageScripts: new PackageScripts({ registry, themes, settings: platform.settings, state }),
    packages: new PackagesDesk({
      folder: environment.applyFolder,
      used: [...registry.activeFolders(state), `local/themes/${config.theme}`],
      alerts,
    }),
    shopTexts: new ShopTexts({ db, changes, media, config, content: theme.content }),
    cdn: registry.buildActive("cdn", store),
    lifecycle: new Lifecycle({ db, carts, events, consents, promotions, alerts, config }),
    retention: new Retention({
      ...{ db, changes, events, browsing, emails, consents, privacy, reviews, promotions, carts },
      ...{ payments, customers, alerts, logs, guard, operators, logger, config },
    }),
    /** Gives the store what it cannot sell without. It can be done any number of times. */
    prepare: async (): Promise<void> => {
      const supplier = await suppliers.ensureActive();
      // The prices of the store are kept by country, and the countries may have changed.
      if (hasOwnRates(supplier) || !(await quotes.areKnown())) await supplierSync.rates();
      await addSamplePages(pages, config);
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
 * Build the analytics that the store has turned on.
 *
 * @param registry The modules.
 * @param context The state of the store, and who the events are about.
 * @returns What receives the events, by name.
 */
function analyticsOf(
  registry: ModuleRegistry,
  context: { state: StoreState; config: StoreConfig; contacts: ContactResolver },
): Record<string, EventSink> {
  return Object.fromEntries(
    context.config.modules.flatMap(({ family, name }) => {
      const sink = family === "analytics" && registry.build("analytics", name, context);
      return sink ? [[name, sink]] : [];
    }),
  );
}

/**
 * Say what the jobs do.
 *
 * @param features The services.
 * @returns One entry per kind of job.
 */
export function jobHandlers(features: Features): JobHandler[] {
  const { emails, expire, prices, deliveries, payments, refunds, payouts, checkout } = features;
  const { progress, settlement, orderChanges, renewals } = features;
  return [
    {
      kind: expireTags,
      run: (all) => expire([...new Set((all as { tags: string[] }[]).flatMap(({ tags }) => tags))]),
    },
    one(turnSale, ({ id }) => prices.turn(id)),
    one(
      sendEmail,
      ({ id }) => emails.deliver(id),
      ({ id }, error) => emails.giveUp(id, error),
    ),
    one(
      deliverEvent,
      ({ id }) => deliveries.deliver(id),
      ({ id }) => deliveries.giveUp(id),
    ),
    one(releasePayment, ({ id }) => payments.release(id)),
    one(followPayment, ({ id }) => checkout.follow(id)),
    one(
      settleOrder,
      ({ id }) => settlement.settle(id),
      ({ id }) => settlement.giveUp(id),
    ),
    one(
      issueInvoices,
      ({ id }) => settlement.invoice(id),
      ({ id }) => settlement.invoiceNotIssued(id),
    ),
    one(
      sendRefund,
      ({ id }) => refunds.send(id),
      ({ id }, error) => refunds.giveUp(id, error),
    ),
    one(handOff, ({ id }) => progress.send(id)),
    one(
      readProgress,
      ({ id, source }) => progress.refresh(id, source),
      ({ id }, error) => progress.notRead(id, error),
    ),
    one(
      openReturn,
      ({ id }) => orderChanges.openAtSupplier(id),
      ({ id }) => orderChanges.returnNotOpened(id),
    ),
    one(syncProfile, ({ customer_id: id, is_choice }) => features.profiles.sync(id, is_choice)),
    one(sendPayout, ({ id }) => payouts.send(id)),
    one(announceRenewal, ({ id }) => renewals.announceOne(id)),
    one(chargeRenewal, ({ id }) => renewals.charge(id)),
  ];
}

/**
 * Say what comes back at a time of the day.
 *
 * @param features The services.
 * @returns The tasks.
 */
export function tasksOf(features: Features): Task[] {
  const { packages, progress, commissions, payouts, disputes, checkout, settlement } = features;
  const { subscriptions, renewals, supplierSync, reports, lifecycle, profiles } = features;
  const { suppressAfterDays } = features.config.lifecycle;
  return [
    { name: "follow-payments", cron: "*/10 * * * *", run: () => checkout.followAll() },
    { name: "remind-carts", cron: "*/10 * * * *", run: () => lifecycle.abandonedCarts() },
    { name: "follow-settlements", cron: "5-59/10 * * * *", run: () => settlement.followAll() },
    { name: "renew-subscriptions", cron: "*/30 * * * *", run: () => renewals.run() },
    { name: "alert-waiting-orders", cron: "0 * * * *", run: () => progress.alertWaiting() },
    { name: "follow-orders", cron: "0 */2 * * *", run: () => progress.followAll() },
    { name: "sync-opt-outs", cron: "15 * * * *", run: () => profiles.syncOptOuts() },
    { name: "sync-supplier-catalog", cron: "20 * * * *", run: () => supplierSync.catalog() },
    { name: "follow-payouts", cron: "25 * * * *", run: () => payouts.follow() },
    { name: "follow-customers", cron: "35 * * * *", run: () => lifecycle.run() },
    { name: "alert-failed-updates", cron: "40 * * * *", run: () => packages.alertFailure() },
    { name: "delete-old-data", cron: "30 2 * * *", run: () => features.retention.run() },
    { name: "count-best-sellers", cron: "50 2 * * *", run: () => features.products.countSold() },
    { name: "sync-shipping-rates", cron: "0 3 * * *", run: () => supplierSync.rates() },
    { name: "check-margins", cron: "30 3 * * *", run: () => reports.checkMargins() },
    { name: "approve-commissions", cron: "0 4 * * *", run: () => commissions.approveDue() },
    { name: "end-subscriptions", cron: "20 4 * * *", run: () => subscriptions.endWithdrawn() },
    {
      name: "suppress-unengaged",
      cron: "0 5 * * 1",
      run: () => profiles.suppressUnengaged(suppressAfterDays),
    },
    { name: "run-payouts", cron: "0 6 * * *", run: () => payouts.runOnSchedule() },
    { name: "remind-disputes", cron: "0 7 * * *", run: () => disputes.remind() },
  ];
}

/** @param kind A kind of job. @param run What one does. @param onFailure After the last try. @returns The handler. */
function one<Data extends object>(
  kind: JobKind<Data>,
  run: (data: Data) => Promise<unknown>,
  onFailure?: (data: Data, error: Error) => Promise<void>,
): JobHandler {
  return {
    kind,
    run: async ([data]) => void (await run(data as Data)),
    ...(onFailure && { onFailure: (data, error) => onFailure(data as Data, error) }),
  };
}
