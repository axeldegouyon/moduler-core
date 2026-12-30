import { hasFeature, type StorefrontConfig, type ThemeContent } from "@moduler/contracts";
import type { Text } from "@moduler/contracts/browser";
import { StoreApi } from "./data/api.js";
import { Backend } from "./data/backend.js";
import { Catalog } from "./data/catalog.js";
import { EdgeCache } from "./data/edge-cache.js";
import { fileHandler } from "./data/files.js";
import { LiveConfig } from "./data/live-config.js";
import { PageWarmer } from "./data/page-warmer.js";
import { type PublicConfig, toPublicConfig } from "./data/public-config.js";
import { readShopContent, type ShopContent, shopTexts } from "./data/shop-content.js";
import { ThemeFiles } from "./data/theme-files.js";
import { PageLibrary } from "./pages/page-library.js";
import type { ShopModule } from "./shop.js";

export { StoreApi, type StoreApiOptions } from "./data/api.js";
export { Backend, BackendError, type BackendOptions } from "./data/backend.js";
export { Catalog, type ProductQuery } from "./data/catalog.js";
export { PageContent } from "./pages/page-content.js";
export { isArticle, type Page, PageLibrary, type PageSummary } from "./pages/page-library.js";
export type { Picture } from "./pages/picture.js";
export type { ShopContent } from "./data/shop-content.js";
export { storeUrl } from "@moduler/contracts";
export * from "./seo/seo.js";
export { CheckoutLayout } from "./theme/checkout-layout.js";
export * from "./theme/module-page.js";
export * from "./theme/views.js";

export interface Storefront {
  /** Reads the config: the regions, the languages, the modules and the settings of now. */
  readConfig: () => Promise<StorefrontConfig>;
  /** Reads the part of the config that the browser may have. */
  readPublicConfig: () => Promise<PublicConfig>;
  catalog: Catalog;
  /** The published pages. */
  pages: PageLibrary;
  /** Reads the texts and the pictures of the shop, for what its theme asks. */
  readShop: <Key extends string>(
    locale: string,
    content: ThemeContent<Key>,
  ) => Promise<ShopContent<Key>>;
  /** Reads the texts of the storefront and of the modules, for the browser. */
  readMessages: (locale: string) => Promise<Readonly<Record<string, Text>>>;
  /** Reads which theme draws the shop now, and the address of its styles. */
  readTheme: () => Promise<{ name: string; stylesheet: string }>;
  /** The handler of `/api/store/[...path]`, for GET, POST and DELETE. */
  handleApi: (request: Request) => Promise<Response>;
  /** The handler of `/static/[...path]`, for GET. */
  handleFile: (request: Request) => Promise<Response>;
  /** The handler of `/theme/[...path]`, for GET. */
  handleThemeFile: (request: Request) => Promise<Response>;
}

/**
 * Connect a storefront to its backend.
 *
 * @param options Where the backend is, the secret that both share, the root of the store, whose
 *   `local/themes/` it reads, and its modules, as the build found them.
 * @returns What the pages of the store read their data from.
 */
export function createStorefront(options: {
  backendUrl: string;
  revalidateSecret?: string;
  root: string;
  modules?: readonly ShopModule[];
}): Storefront {
  const { backendUrl, revalidateSecret, root, modules = [] } = options;
  const backend = new Backend({ url: backendUrl, secret: revalidateSecret });
  const config = new LiveConfig(backend);
  const catalog = new Catalog(backend);
  const themes = new ThemeFiles(root);
  const api = new StoreApi({
    config,
    backend,
    catalog,
    modules,
    revalidateSecret,
    // Next sets PORT for itself, whatever started it.
    warmer: new PageWarmer(catalog, config, `http://127.0.0.1:${process.env.PORT ?? "3000"}`),
    edge: new EdgeCache(backend, config),
  });
  const activeModules = async () => {
    const current = await config.read();
    return modules.filter(({ folder }) => hasFeature(current, folder));
  };
  return {
    readConfig: config.read,
    readPublicConfig: async () => toPublicConfig(await config.read()),
    catalog,
    pages: new PageLibrary(backend, config),
    readShop: async (locale, content) =>
      readShopContent(backend, locale, content, await activeModules()),
    readMessages: async (locale) => shopTexts(locale, await activeModules()),
    readTheme: async () => {
      const name = themes.choose((await config.read()).theme);
      return { name, stylesheet: themes.stylesheet(name) };
    },
    handleApi: api.handle,
    handleFile: fileHandler(backendUrl),
    handleThemeFile: themes.handle,
  };
}
