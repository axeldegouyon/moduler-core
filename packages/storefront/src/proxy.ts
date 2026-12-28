import { findModule, labelsOf, type StorefrontConfig } from "@moduler/config";
import { type NextRequest, NextResponse } from "next/server";
import { LOCALE_COOKIE } from "./data/cookies.js";
import { type BackendSource, Polled } from "./polled.js";
import { movedTo, type RawRedirect, toAddresses } from "./redirects.js";
import {
  permissionsPolicy,
  securityPolicy,
  type SecurityPolicyOptions,
} from "./security-policy.js";

/** Where the config of the store is, and what the security policy allows besides its modules. */
export interface StoreProxyOptions extends SecurityPolicyOptions, BackendSource {}

/**
 * Build what runs before each page: it sends an address without a language to the one the
 * visitor chose, or else their browser's, for example `/r/anna` to `/fr/r/anna`. It sends the old
 * address of a product, a category or a page to the new one, for good. It adds the security policies
 * of the store, and the labels by which its CDN forgets a page, when it needs them. The app calls it
 * from its `proxy.ts`.
 *
 * @param options Where the backend is, and what the security policy allows.
 * @returns The proxy. It answers 503 as long as the backend has never given the config.
 */
export function storeProxy(options: StoreProxyOptions) {
  const config = new Polled(options, "/store/moduler/config", (answer) =>
    prepare(answer as StorefrontConfig, options),
  );
  const addresses = new Polled(options, "/store/moduler/redirects", (answer) =>
    toAddresses((answer as { redirects: RawRedirect[] }).redirects),
  );
  return async (request: NextRequest): Promise<NextResponse> => {
    // The first visitor of a quiet store can be a search engine that follows an old address: an old
    // list would tell it that the page is gone.
    const [store, old] = await Promise.all([config.get(), addresses.get()]);
    if (!store) return unavailable();
    const { pathname } = request.nextUrl;
    const moved = old && movedTo(old, store.config.locales, pathname);
    const response = moved ? movedResponse(request, moved) : localeResponse(store.config, request);
    for (const [name, value] of store.headers(pathname)) response.headers.set(name, value);
    return response;
  };
}

/** @param config The config. @param options The security policy. @returns What each page needs. */
function prepare(config: StorefrontConfig, options: SecurityPolicyOptions) {
  const policy = securityPolicy(config, options);
  const permissions = permissionsPolicy(config);
  const labels = findModule(config, "cdn")?.pageLabels;
  const isLocal = config.identity.domain.startsWith("localhost");
  return {
    config,
    headers: (pathname: string): [string, string][] => [
      ["Content-Security-Policy", policy],
      ["Permissions-Policy", permissions],
      ...(labels
        ? [[labels.header, labelsOf(pathname).join(labels.separator)] as [string, string]]
        : []),
      ...(isLocal ? [] : [["Strict-Transport-Security", "max-age=31536000"] as [string, string]]),
    ],
  };
}

/** @returns What visitors and search engines see while the store starts: come back soon. */
function unavailable(): NextResponse {
  return new NextResponse("The store is starting. Please try again in a moment.", {
    status: 503,
    headers: { "Retry-After": "10", "Cache-Control": "no-store" },
  });
}

/** @param request A request. @param pathname The new address. @returns The way there, for good. */
function movedResponse(request: NextRequest, pathname: string): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  const response = NextResponse.redirect(url, 301);
  // Browsers would keep it for ever, and the address can be given to something else one day.
  response.headers.set("Cache-Control", "public, max-age=3600");
  return response;
}

/** @param config The locales. @param request A request. @returns The page, or the way to it. */
function localeResponse(config: StorefrontConfig, request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  if (config.locales.includes(pathname.split("/")[1]!)) return NextResponse.next();
  const url = request.nextUrl.clone();
  const chosen = request.cookies.get(LOCALE_COOKIE)?.value ?? "";
  const locale = config.locales.includes(chosen)
    ? chosen
    : pickLocale(config, request.headers.get("accept-language"));
  url.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;
  const response = NextResponse.redirect(url);
  // A cache in front of the store would send every visitor to the language of the first one.
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

/**
 * Pick the locale that suits a browser best.
 *
 * @param config The store's locales.
 * @param header The browser's `accept-language`.
 * @returns A locale of the store; the default one when none suits.
 */
export function pickLocale(
  config: Pick<StorefrontConfig, "locales" | "defaultLocale">,
  header: string | null,
): string {
  const { locales, defaultLocale } = config;
  const wanted = (header ?? "")
    .split(",")
    .map((entry) => {
      const [tag = "", quality] = entry.trim().split(";q=");
      return { tag: tag.toLowerCase(), quality: quality ? Number(quality) : 1 };
    })
    .filter(({ tag, quality }) => tag && quality > 0)
    .sort((a, b) => b.quality - a.quality);
  for (const { tag } of wanted) {
    const exact = locales.find((locale) => locale.toLowerCase() === tag);
    if (exact) return exact;
    const [language] = tag.split("-");
    if (defaultLocale.split("-")[0] === language) return defaultLocale;
    const similar = locales.find((locale) => locale.split("-")[0] === language);
    if (similar) return similar;
  }
  return defaultLocale;
}
