import { container as rootContainer } from "@medusajs/framework";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import {
  type ContactResolver,
  type EventSink,
  findModule,
  paymentProviderId,
  type InstalledModule,
  type StoreConfig,
} from "@moduler/config";
import { THEMES_FOLDER } from "@moduler/config/theme";
import { MarketingSink } from "./adapters/marketing-sink";
import { OrderEmailSink } from "./adapters/order-email-sink";
import { openRedis, RedisCounter } from "./adapters/redis-counter";
import { ACCOUNTS_MODULE } from "./modules/accounts";
import type AccountsModuleService from "./modules/accounts/service";
import { AFFILIATES_MODULE } from "./modules/affiliates";
import type AffiliatesModuleService from "./modules/affiliates/service";
import { DISPUTES_MODULE } from "./modules/disputes";
import type DisputesModuleService from "./modules/disputes/service";
import { EMAILS_MODULE } from "./modules/emails";
import type EmailsModuleService from "./modules/emails/service";
import { EVENTS_MODULE } from "./modules/events";
import type EventsModuleService from "./modules/events/service";
import { INVOICES_MODULE } from "./modules/invoices";
import type InvoicesModuleService from "./modules/invoices/service";
import { LOGS_MODULE } from "./modules/logs";
import type LogsModuleService from "./modules/logs/service";
import { MEDIA_MODULE } from "./modules/media";
import type MediaModuleService from "./modules/media/service";
import { CUSTOMER_ORDERS_MODULE } from "./modules/orders";
import type CustomerOrdersModuleService from "./modules/orders/service";
import { PAGES_MODULE } from "./modules/pages";
import type PagesModuleService from "./modules/pages/service";
import { PRODUCT_INFO_MODULE } from "./modules/product-info";
import type ProductInfoModuleService from "./modules/product-info/service";
import { CATALOG_TEXTS_MODULE } from "./modules/catalog-texts";
import type CatalogTextsModuleService from "./modules/catalog-texts/service";
import { REDIRECTS_MODULE } from "./modules/redirects";
import type RedirectsModuleService from "./modules/redirects/service";
import { REPORTING_MODULE } from "./modules/reporting";
import type ReportingModuleService from "./modules/reporting/service";
import { REVIEWS_MODULE } from "./modules/reviews";
import type ReviewsModuleService from "./modules/reviews/service";
import { SHOP_MODULE } from "./modules/shop";
import type ShopModuleService from "./modules/shop/service";
import { SETTINGS_MODULE } from "./modules/settings";
import type SettingsModuleService from "./modules/settings/service";
import type { StoreState } from "./modules/settings/service";
import { SUBSCRIPTIONS_MODULE } from "./modules/subscriptions";
import type SubscriptionsModuleService from "./modules/subscriptions/service";
import { SUPPLY_MODULE } from "./modules/supply";
import type SupplyModuleService from "./modules/supply/service";
import { Accounts } from "./services/accounts/accounts";
import { People } from "./services/accounts/people";
import { SignIn } from "./services/accounts/sign-in";
import { SignInGuard } from "./services/accounts/sign-in-guard";
import { AffiliateDesk } from "./services/affiliates/affiliate-desk";
import { AffiliatePortal } from "./services/affiliates/affiliate-portal";
import { type OperatorAlert, OperatorAlerts } from "./services/alerts/operator-alerts";
import { Disputes } from "./services/disputes/disputes";
import { EmailComposer } from "./services/emails/email-composer";
import { EmailDesk } from "./services/emails/email-desk";
import { EventDispatcher } from "./services/events/event-dispatcher";
import { findChangedProducts } from "./services/store/changed-products";
import { StorefrontCache } from "./services/store/storefront-cache";
import { EventPublisher } from "./services/events/event-publisher";
import type { ConsentChecker } from "./services/events/ports";
import { SinkRegistry } from "./services/events/sink-registry";
import { Invoices } from "./services/invoices/invoices";
import { LifecycleScheduler } from "./services/lifecycle/lifecycle-scheduler";
import { ActivityLog } from "./services/logs/activity-log";
import { MarketingProfiles } from "./services/marketing/marketing-profiles";
import { JourneyLinks } from "./services/marketing/journey-links";
import { MediaLibrary } from "./services/media/media-library";
import { Emails } from "./services/notifications/emails";
import { OrderEmailDetails } from "./services/notifications/order-email-details";
import { OrderChanges } from "./services/orders/order-changes";
import { SignedLinks } from "./services/orders/order-links";
import { OrderLock } from "./services/orders/order-lock";
import { OrderLifecycle } from "./services/orders/order-lifecycle";
import { OrderStatusService } from "./services/orders/order-status";
import { Withdrawals } from "./services/orders/withdrawals";
import { Pages } from "./services/pages/pages";
import { AccountCarts } from "./services/payments/account-carts";
import { CardPayments } from "./services/payments/card-payments";
import { OneClickBuy } from "./services/payments/one-click";
import { SavedCards } from "./services/payments/saved-cards";
import { AffiliatePayouts } from "./services/payouts/affiliate-payouts";
import { SubscriptionNotices } from "./services/subscriptions/subscription-notices";
import { SubscriptionRenewals } from "./services/subscriptions/subscription-renewals";
import { Subscriptions } from "./services/subscriptions/subscriptions";
import { DataRetention } from "./services/privacy/data-retention";
import { OrderRetention } from "./services/privacy/order-retention";
import { PrivacyService } from "./services/privacy/privacy-service";
import { CartCodes } from "./services/promotions/cart-codes";
import { CouponIssuer } from "./services/promotions/coupon-issuer";
import { Addresses } from "./services/addresses/addresses";
import { UnitEconomics } from "./services/reporting/unit-economics";
import { ReviewDesk } from "./services/reviews/review-desk";
import { ShopDesk } from "./services/shop/shop-desk";
import { chooseTheme, type StoreTheme } from "./services/themes/themes";
import { ModuleRegistry } from "./services/modules/module-registry";
import { PackagesDesk } from "./services/modules/packages-desk";
import { ModulesDesk } from "./services/modules/modules-desk";
import { PackageScripts } from "./services/modules/package-scripts";
import { SettingsDesk } from "./services/settings/settings-desk";
import { SetupDesk } from "./services/settings/setup-desk";
import { ContactDirectory } from "./services/store/contact-directory";
import { FulfillmentMirror } from "./services/store/fulfillment-mirror";
import { OrderReader } from "./services/store/order-reader";
import { PriceHistory } from "./services/store/price-history";
import { StoreSetup } from "./services/store/store-setup";
import { CatalogSync } from "./services/supply/catalog-sync";
import { hasOwnRates, SupplierGatewayRegistry } from "./services/supply/gateway-registry";
import { OrderRouting } from "./services/supply/order-routing";
import { OrderStatusSync } from "./services/supply/order-status-sync";
import { ShippingQuoteService } from "./services/supply/shipping-quotes";
import { SupplierDesk } from "./services/supply/supplier-desk";
import { dayIn } from "./lib/day";
import { RateLimiter } from "./lib/rate-limit";
import { withdrawalEnd } from "./modules/orders/domain/withdrawal-period";
import { OwnDelivery } from "./services/supply/own-delivery";
import { SupplierProducts } from "./services/supply/supplier-products";
import { SupplierSync } from "./services/supply/supplier-sync";
import { Suppliers } from "./services/supply/suppliers";
import { WebhookEndpoints } from "./services/webhooks/webhook-endpoints";

export const PLUGIN_NAME = "@moduler/core";

type Env = Readonly<Record<string, string | undefined>>;

/** Options of the plugin in the store's `medusa-config`. */
export interface ModulerPluginOptions {
  /** The host name customers type. */
  domain: string;
  /** The modules that the store has in `local/modules/`. */
  modules?: readonly InstalledModule[];
  /** The themes that the store has in `local/themes/`, by name. */
  themes?: Readonly<Record<string, StoreTheme>>;
}

/** Every service of the application, built from what the operators decided. */
export type Runtime = ReturnType<typeof buildRuntime>;

/** What stays the same while the application runs, and the services of the current state. */
interface Installation {
  modules: ModuleRegistry;
  themes: Readonly<Record<string, StoreTheme>>;
  gateways: SupplierGatewayRegistry;
  limiter: RateLimiter;
  state?: StoreState;
  runtime?: Runtime;
}

const installations = new WeakMap<object, Installation>();

/**
 * Find what the store gave to the plugin.
 *
 * @param container Medusa's container, or a scope of it.
 * @returns The modules and the themes.
 * @throws {Error} If the plugin has no options.
 */
function installationOf(container: MedusaContainer): Installation {
  const configModule = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE);
  const known = installations.get(configModule);
  if (known) return known;
  const plugin = (configModule.plugins ?? []).find(
    (entry) => typeof entry !== "string" && entry.resolve === PLUGIN_NAME,
  );
  const options = typeof plugin === "object" ? (plugin.options as unknown) : undefined;
  const {
    domain,
    modules: installed = [],
    themes = {},
  } = (options ?? {}) as Partial<ModulerPluginOptions>;
  if (!domain) throw new Error(`${PLUGIN_NAME}: the plugin options need the domain of the store`);
  const modules = createRegistry(installed, domain, process.env);
  const installation = {
    modules,
    themes,
    gateways: new SupplierGatewayRegistry(modules),
    limiter: createLimiter(container, configModule.projectConfig.redisUrl, process.env),
  };
  installations.set(configModule, installation);
  return installation;
}

/**
 * Prepare what limits the requests of a visitor.
 *
 * @param container Medusa's container.
 * @param redisUrl The address of Redis, if the store has one.
 * @param env Where the secrets of the server are read.
 * @returns The limiter.
 */
function createLimiter(
  container: MedusaContainer,
  redisUrl: string | undefined,
  env: Env,
): RateLimiter {
  if (!redisUrl) return new RateLimiter();
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  return new RateLimiter(
    new RedisCounter(openRedis(redisUrl), env.MODULER_SIGNING_SECRET!),
    ({ message }) =>
      logger.warn(`The requests of the visitors have no limit until Redis answers: ${message}`),
  );
}

/**
 * Gather the modules of a store.
 *
 * @param modules Those of its `local/modules/` folder.
 * @param domain The host name customers type.
 * @param env Where the secrets of the server are read.
 * @returns The registry.
 */
export function createRegistry(
  modules: readonly InstalledModule[],
  domain: string,
  env: Env,
): ModuleRegistry {
  return new ModuleRegistry(modules, domain, {
    encryption: env.MODULER_ENCRYPTION_KEY!,
    signing: env.MODULER_SIGNING_SECRET!,
  });
}

/**
 * Get the services of the running application, with what the operators decided. Ask for them at
 * each request, job or event: they are built again when something changes.
 *
 * @param container Medusa's container, or a scope of it.
 * @returns The services.
 * @throws {Error} If the plugin has no options.
 */
export async function getRuntime(container: MedusaContainer): Promise<Runtime> {
  const installation = installationOf(container);
  const state = await container.resolve<SettingsModuleService>(SETTINGS_MODULE).current();
  if (!installation.runtime || installation.state !== state) {
    // The services outlive the request that first asks for them, so they get the root container.
    installation.runtime = buildRuntime(rootContainer, installation, state, process.env);
    installation.state = state;
  }
  return installation.runtime;
}

/**
 * Build the services and connect them to each other.
 *
 * @param container Medusa's root container.
 * @param installation The modules and the themes of the store.
 * @param state What the operators decided.
 * @param env Where secrets are read.
 * @returns The services.
 */
function buildRuntime(
  container: MedusaContainer,
  { modules, themes, gateways, limiter }: Installation,
  state: StoreState,
  env: Env,
) {
  const { base, config } = modules.config(state);
  const store = { state, config };
  gateways.use(store);
  const { timeZone } = config.identity;
  const theme = chooseTheme(themes, config.theme);
  const settings = container.resolve<SettingsModuleService>(SETTINGS_MODULE);
  const signingSecret = env.MODULER_SIGNING_SECRET!;
  const encryptionKey = env.MODULER_ENCRYPTION_KEY!;

  const supply = container.resolve<SupplyModuleService>(SUPPLY_MODULE);
  const eventStore = container.resolve<EventsModuleService>(EVENTS_MODULE);
  const affiliates = container.resolve<AffiliatesModuleService>(AFFILIATES_MODULE);
  const customerOrders = container.resolve<CustomerOrdersModuleService>(CUSTOMER_ORDERS_MODULE);
  const subscriptionStore = container.resolve<SubscriptionsModuleService>(SUBSCRIPTIONS_MODULE);
  const reviews = container.resolve<ReviewsModuleService>(REVIEWS_MODULE);
  const productInfo = container.resolve<ProductInfoModuleService>(PRODUCT_INFO_MODULE);
  const reporting = container.resolve<ReportingModuleService>(REPORTING_MODULE);
  const accountStore = container.resolve<AccountsModuleService>(ACCOUNTS_MODULE);
  const logStore = container.resolve<LogsModuleService>(LOGS_MODULE);
  const invoiceStore = container.resolve<InvoicesModuleService>(INVOICES_MODULE);
  const disputeStore = container.resolve<DisputesModuleService>(DISPUTES_MODULE);
  const redirectStore = container.resolve<RedirectsModuleService>(REDIRECTS_MODULE);
  const catalogTexts = container.resolve<CatalogTextsModuleService>(CATALOG_TEXTS_MODULE);
  const mediaStore = container.resolve<MediaModuleService>(MEDIA_MODULE);
  const pageStore = container.resolve<PagesModuleService>(PAGES_MODULE);
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const logs = new ActivityLog(logStore, logger);
  const guard = new SignInGuard(accountStore, signingSecret);

  const orders = new OrderReader(container);
  const contacts = new ContactDirectory(container);
  const emails = new Emails(container);
  const links = new SignedLinks(config, signingSecret);
  const mirror = new FulfillmentMirror(container);
  const alerts = new OperatorAlerts(
    logger,
    [
      async (alert) => {
        await container.resolve(Modules.NOTIFICATION).createNotifications({
          to: "",
          channel: "feed",
          template: "admin-ui",
          idempotency_key: `feed:${dailyKey(alert, timeZone)}`,
          data: { ...alert },
        });
      },
      (alert) =>
        emails.send({
          template: "operator_alert",
          to: config.identity.supportEmail,
          locale: config.defaultLocale,
          idempotencyKey: dailyKey(alert, timeZone),
          data: { ...alert },
        }),
    ],
    config.defaultLocale,
  );

  const lock = new OrderLock(container);
  const consent: ConsentChecker = {
    allows: (subject, purpose) => eventStore.allows(subject, purpose, config.consent.validDays),
  };

  const marketing = modules.buildActive("marketing", store);
  const journeyLinks = new JourneyLinks(links, reviews, config);
  const invoices = new Invoices({ container, store: invoiceStore, orders, alerts, config });
  const orderEmails = new OrderEmailDetails(container, supply, customerOrders, orders);
  const sinks = new SinkRegistry(
    {
      email: new OrderEmailSink(emails, orders, links, config, orderEmails, invoices),
      ...(findModule(config, "marketing") && {
        marketing: new MarketingSink(marketing, contacts, (event, locale) =>
          journeyLinks.forEvent(event, locale),
        ),
      }),
      ...eventSinks(modules, { ...store, contacts }),
    },
    consent,
    contacts,
    encryptionKey,
  );
  const events = new EventPublisher(eventStore, sinks);
  const dispatcher = new EventDispatcher(
    eventStore,
    sinks,
    alerts,
    logger,
    config.security.webhookMaxFailures,
  );

  const quotes = new ShippingQuoteService(supply, config.shipping, timeZone);
  const suppliers = new Suppliers(supply, gateways);
  const supplierSync = new SupplierSync(supply, suppliers, alerts, config.shipping);
  const shared = { supply, suppliers, orders, events, alerts, lock };
  const own = new OwnDelivery(container, supply, suppliers, timeZone);
  const routing = new OrderRouting({ ...shared, quotes, own, settings: config.handoff });
  const lifecycle = new OrderLifecycle({
    container,
    flags: config.flags,
    orders,
    events,
    affiliates,
    routing,
    alerts,
    lock,
    supply,
  });
  const status = new OrderStatusSync({
    ...shared,
    routing,
    onStage: async (orderId, stage, occurredAt) => {
      if (stage !== "DELIVERED") return;
      const approveAfter = withdrawalEnd(occurredAt, config.returns.windowDays, timeZone);
      await affiliates.scheduleApproval(orderId, approveAfter);
    },
    afterStage: async (orderId, stage) => {
      if (stage === "SHIPPED") await mirror.ship(orderId);
      if (stage === "DELIVERED") await mirror.deliver(orderId);
    },
  });

  const changes = new OrderChanges({
    container,
    supply,
    affiliates,
    suppliers,
    orders,
    events,
    alerts,
    lock,
    disputes: disputeStore,
  });
  // Also those that were turned off: their customers can still contest a payment, or remove a card.
  const payments = modules.list("payment").flatMap(({ definition }) => {
    const adapter = modules.build("payment", definition.name, store);
    return adapter ? [{ definition, adapter }] : [];
  });
  const disputes = new Disputes({
    container,
    store: disputeStore,
    providers: new Map(
      payments.flatMap(({ definition, adapter }) =>
        adapter.disputes ? [[definition.name, adapter.disputes]] : [],
      ),
    ),
    events: eventStore,
    orders,
    affiliates,
    changes,
    alerts,
    config,
  });
  const orderStatus = new OrderStatusService(supply, orders, links, config, invoices);
  const withdrawals = new Withdrawals({
    statements: customerOrders,
    orders,
    changes,
    status: orderStatus,
    links,
    events,
    alerts,
    logger,
  });
  const profiles = new MarketingProfiles(container, marketing, events);
  const coupons = new CouponIssuer(container, affiliates);
  const economics = new UnitEconomics({ container, config, supply, quotes, orders, reporting });
  const cards = new SavedCards(
    container,
    new Map(
      payments.flatMap(({ definition: { name }, adapter }) => {
        const isOn = findModule(config, "payment", name) !== undefined;
        return adapter.cards
          ? [[paymentProviderId(name), { name, isOn, port: adapter.cards }]]
          : [];
      }),
    ),
  );
  const cardPayments = new CardPayments(container, cards);
  const accountCarts = new AccountCarts(container, config);
  const notices = new SubscriptionNotices(container, emails, links, config);
  const subscriptions = new Subscriptions({
    container,
    store: subscriptionStore,
    supply,
    quotes,
    cards,
    events,
    notices,
    config,
    logger,
  });
  const payoutGateways = new Map(
    payments.flatMap(({ definition: { name, title, payoutAccount }, adapter }) => {
      const gateway = adapter.payouts;
      if (!gateway || !config.affiliates.payouts.providers.includes(name)) return [];
      return [[name, { title, asksEmail: payoutAccount === "email", gateway }] as const];
    }),
  );
  const catalogSync = new CatalogSync({
    container,
    supply,
    sync: supplierSync,
    economics,
    alerts,
    settings: config.economics,
  });
  const reviewDesk = new ReviewDesk(container, reviews, orders);
  const privacy = new PrivacyService({
    container,
    events: eventStore,
    customerOrders,
    subscriptionStore,
    reviews,
    reviewDesk,
    affiliates,
    marketing,
    emails,
    cards,
    links,
    alerts,
    config,
    signingSecret,
    logs: logStore,
    invoiceStore,
  });
  const retention = new DataRetention({
    container,
    events: eventStore,
    reviews,
    affiliates,
    emails,
    orders: new OrderRetention({
      container,
      supply,
      customerOrders,
      subscriptionStore,
      reviews,
      reviewDesk,
      affiliates,
      invoiceStore,
      disputeStore,
      logger,
      settings: config.retention.orders,
    }),
    settings: config.retention,
    logs,
    accounts: accountStore,
  });

  const addressesWith = (languages: StoreConfig) =>
    new Addresses({
      container,
      texts: catalogTexts,
      redirects: redirectStore,
      pages: pageStore,
      config: languages,
    });
  const addresses = addressesWith(config);
  const storefrontCache = new StorefrontCache({
    storefrontUrl: env.STOREFRONT_URL ?? links.storeUrl,
    secret: env.STOREFRONT_REVALIDATE_SECRET,
    logger,
    findProducts: (change) => findChangedProducts(container, addresses, change),
  });
  /** Give Medusa the regions, the languages and the payments of now. */
  const applySetup = async () => {
    const supplier = await suppliers.active();
    const state = await settings.latest();
    const { config: now } = modules.config(state);
    if (hasOwnRates(supplier)) {
      // The prices of the store are kept by country, and the countries may have changed.
      gateways.use({ state, config: now });
      await supplierSync.syncRates();
    }
    await new StoreSetup(container, now, supplier.ship_from_country).run();
    // A new language needs addresses of its own.
    const inLanguages = addressesWith(now);
    await inLanguages.complete("PRODUCT");
    await inLanguages.complete("CATEGORY");
  };
  const accounts = new Accounts({
    container,
    store: accountStore,
    emails,
    config,
    adminUrl: env.ADMIN_URL ?? "http://localhost:9000",
  });
  const shopStore = container.resolve<ShopModuleService>(SHOP_MODULE);
  const mediaLibrary = new MediaLibrary(container, mediaStore, pageStore, shopStore);
  return {
    /** What is known of the store besides its settings. */
    base,
    config,
    logger,
    logs,
    guard,
    accounts,
    accountStore,
    people: new People({ container, accounts, subscriptionStore, subscriptions, cards, privacy }),
    invoices,
    invoiceStore,
    disputes,
    disputeStore,
    storefrontCache,
    addresses,
    catalogTexts,
    redirectStore,
    mediaLibrary,
    mediaStore,
    pages: new Pages({
      store: pageStore,
      media: mediaLibrary,
      redirects: redirectStore,
      storefrontCache,
      config,
    }),
    pageStore,
    shop: new ShopDesk({
      store: shopStore,
      media: mediaLibrary,
      storefrontCache,
      config,
      content: theme.content,
    }),
    emailDesk: new EmailDesk({
      container,
      store: container.resolve<EmailsModuleService>(EMAILS_MODULE),
      composer: new EmailComposer(config, theme.emailLayout),
      emails,
      config,
    }),
    settings: new SettingsDesk({ container, store: settings, base, storefrontCache, logger }),
    modules: new ModulesDesk({
      registry: modules,
      store: settings,
      supply,
      storefrontCache,
      adminUrl: env.ADMIN_URL ?? "http://localhost:9000",
      logger,
      applySetup,
    }),
    packageScripts: new PackageScripts({ container, registry: modules, themes, settings }),
    packagesDesk: new PackagesDesk({
      folder: env.APPLY_FOLDER || undefined,
      used: [...modules.activeFolders(state), `${THEMES_FOLDER}/${config.theme}`],
      alerts,
    }),
    setup: new SetupDesk({
      container,
      store: settings,
      registry: modules,
      themes,
      pages: pageStore,
      shop: shopStore,
      storefrontCache,
      logger,
      applySetup,
    }),
    /** The names for people of the payment modules, by the name of the module. */
    paymentTitles: new Map(
      modules.list("payment").map(({ definition: { name, title } }) => [name, title]),
    ),
    /** The CDN in front of the store. */
    cdn: modules.buildActive("cdn", store),
    productInfo,
    reviews,
    reviewDesk,
    signIn: new SignIn({
      container,
      affiliates,
      events: eventStore,
      emails,
      links,
      config,
      guard,
      logs,
    }),
    cards,
    oneClick: new OneClickBuy(container, accountCarts, cards, cardPayments),
    subscriptions,
    renewals: new SubscriptionRenewals({
      container,
      store: subscriptionStore,
      subscriptions,
      notices,
      carts: accountCarts,
      payments: cardPayments,
      cards,
      orders,
      events,
      alerts,
      logger,
      config,
    }),
    payoutGateways,
    payouts: new AffiliatePayouts({
      affiliates,
      gateways: payoutGateways,
      emails,
      alerts,
      links,
      logger,
      config,
    }),
    portal: new AffiliatePortal(container, affiliates, links, payoutGateways),
    changes,
    orderStatus,
    withdrawals,
    privacy,
    retention,
    consent,
    profiles,
    reporting,
    economics,
    catalogSync,
    supplierProducts: new SupplierProducts(container, supply, suppliers, catalogSync),
    affiliateDesk: new AffiliateDesk(container, affiliates, config),
    priceHistory: new PriceHistory(container, productInfo, config),
    webhookEndpoints: new WebhookEndpoints(eventStore, sinks, encryptionKey),
    scheduler: new LifecycleScheduler({
      container,
      events,
      store: eventStore,
      consent,
      supply,
      alerts,
      contacts,
      coupons,
      orders,
      marketing,
      profiles,
      config,
    }),
    cartCodes: new CartCodes(container, affiliates, config.promotions),
    coupons,
    supply,
    eventStore,
    affiliates,
    customerOrders,
    subscriptionStore,
    orders,
    contacts,
    emails,
    links,
    alerts,
    marketing,
    sinks,
    events,
    dispatcher,
    suppliers,
    supplierDesk: new SupplierDesk({
      supply,
      suppliers,
      own,
      gateways,
      sync: supplierSync,
      catalog: catalogSync,
      offerShipping: applySetup,
      regions: config.regions,
    }),
    quotes,
    supplierSync,
    routing,
    lifecycle,
    status,
    mirror,
    limiter,
    encryptionKey,
  };
}

/**
 * Build the tools that receive the store's events on the server.
 *
 * @param modules The modules of the store.
 * @param context The state of the store, and who the events are about.
 * @returns The sinks, by name.
 */
function eventSinks(
  modules: ModuleRegistry,
  context: { state: StoreState; config: StoreConfig; contacts: ContactResolver },
): Record<string, EventSink> {
  const active = context.config.modules.filter(({ receivesEvents }) => receivesEvents);
  return Object.fromEntries(
    active.flatMap(({ name }) => {
      const sink = modules.build("analytics", name, context);
      return sink ? [[name, sink] as const] : [];
    }),
  );
}

/** @param alert An alert. @param timeZone Where the store is. @returns A key that repeats it at most once a day. */
function dailyKey({ title, description }: OperatorAlert, timeZone: string): string {
  return `alert:${title}:${description}:${dayIn(timeZone, new Date())}`;
}
