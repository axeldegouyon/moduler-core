import {
  type BaseConfig,
  type CdnAdapters,
  type StorefrontConfig,
  StoreConfigError,
} from "@modulerjs/config";
import { StoreApi } from "./data/api.js";
import { Backend } from "./data/backend.js";
import { Catalog } from "./data/catalog.js";
import { EdgeCache } from "./data/edge-cache.js";
import { fileHandler } from "./data/files.js";
import { LiveConfig } from "./data/live-config.js";
import { PageWarmer } from "./data/page-warmer.js";
import { type PublicConfig, toPublicConfig } from "./data/public-config.js";
import { PageLibrary } from "./pages/page-library.js";
import { PageList } from "./pages/page-list.js";

export { StoreApi, type StoreApiOptions } from "./data/api.js";
export { Backend, BackendError, type BackendOptions } from "./data/backend.js";
export { Catalog, type ProductQuery } from "./data/catalog.js";
export { PageContent } from "./pages/page-content.js";
export {
  isArticle,
  type Page,
  PageLibrary,
  type PagePicture,
  type PageSummary,
} from "./pages/page-library.js";
export { PageList, REQUIRED_PAGES } from "./pages/page-list.js";
export { storeUrl } from "@modulerjs/config";
export * from "./seo/seo.js";
export { CheckoutLayout } from "./theme/checkout-layout.js";
export * from "./theme/views.js";

export interface Storefront {
  /** The languages, the regions, the domain: what is known without the backend. */
  base: BaseConfig;
  /** Reads the config with the settings of now. */
  readConfig: () => Promise<StorefrontConfig>;
  /** Reads the part of the config that the browser may have. */
  readPublicConfig: () => Promise<PublicConfig>;
  catalog: Catalog;
  /** The pages of the admin and the files of the store. */
  pages: PageLibrary;
  /** The handler of `/api/store/[...path]`, for GET, POST and DELETE. */
  handleApi: (request: Request) => Promise<Response>;
  /** The handler of `/static/[...path]`, for GET. */
  handleFile: (request: Request) => Promise<Response>;
}

/**
 * Connect a storefront to its backend and content.
 *
 * @param options The store config, where the backend is, the storefront's public key, the
 * content directory, the secret the backend sends when the catalog, a page or a setting changes,
 * and the CDNs the store installs.
 * @returns What the pages of the store read their data from.
 * @throws {StoreConfigError} If the CDN in use has no adapter, or lacks a secret.
 */
export function createStorefront(options: {
  config: BaseConfig;
  backendUrl: string;
  publishableKey: string | (() => string);
  contentDirectory: string;
  revalidateSecret?: string;
  cdns?: CdnAdapters;
}): Storefront {
  const { config: base, backendUrl, publishableKey, contentDirectory, revalidateSecret } = options;
  const backend = new Backend({ url: backendUrl, publishableKey, secret: revalidateSecret });
  const config = new LiveConfig(base, backend);
  const catalog = new Catalog(backend, config);
  const api = new StoreApi({
    config,
    backend,
    catalog,
    revalidateSecret,
    // Next sets PORT for itself, whatever started it.
    warmer: new PageWarmer(catalog, base.locales, `http://127.0.0.1:${process.env.PORT ?? "3000"}`),
    edge: edgeCacheOf(base, options.cdns),
  });
  return {
    base,
    readConfig: config.read,
    readPublicConfig: async () => toPublicConfig(await config.read()),
    catalog,
    pages: new PageLibrary(new PageList(contentDirectory, base.locales), backend, base.locales),
    handleApi: api.handle,
    handleFile: fileHandler(backendUrl),
  };
}

/**
 * Connect the CDN of a store.
 *
 * @param config The store config, which names the CDN.
 * @param cdns The CDNs the store installs.
 * @returns The cache, or nothing when the store has no CDN.
 * @throws {StoreConfigError} If the CDN has no adapter, or lacks a secret; the message names it.
 */
function edgeCacheOf(config: BaseConfig, cdns: CdnAdapters = {}): EdgeCache | undefined {
  const active = config.integrations.find(({ family }) => family === "cdn");
  if (!active) return undefined;
  const create = Object.hasOwn(cdns, active.name) ? cdns[active.name] : undefined;
  if (!create) {
    throw new StoreConfigError([`STORE_CDN_ADAPTER_KEY: "${active.name}" has no adapter`]);
  }
  // The backend checks the other secrets; it does not know this one.
  const missing = active.secrets.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    throw new StoreConfigError(missing.map((name) => `${name}: environment variable is not set`));
  }
  return new EdgeCache(create({ config, env: process.env }), config.locales);
}
