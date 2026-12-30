import { labelsOf, type StorefrontConfig } from "@moduler/contracts";
import { publicPath, readAddress } from "@moduler/contracts/browser";
import { type NextRequest, NextResponse } from "next/server";
import { LOCALE_COOKIE } from "./data/cookies.js";
import { type BackendSource, Polled } from "./polled.js";
import {
  permissionsPolicy,
  securityPolicy,
  type SecurityPolicyOptions,
} from "./security-policy.js";

/** Where the config of the store is, and what the security policy allows besides its modules. */
export interface StoreProxyOptions extends SecurityPolicyOptions, BackendSource {}

/**
 * Build what runs before each page. It finds the page of an address, whose words are those of its
 * language: `/produits/tasse` is `products/tasse` in French. It sends any other way to write this
 * address to the right one, and a visitor who opens the home page to the one in their language. It
 * adds the security policies of the store, and the labels by which its CDN forgets a page, when it
 * needs them. The app calls it from its `proxy.ts`.
 *
 * @param options Where the backend is, and what the security policy allows.
 * @returns The proxy. It answers 503 as long as the backend has never given the config.
 */
export function storeProxy(options: StoreProxyOptions) {
  const config = new Polled(options, "/store/config", (answer) =>
    prepare(answer as StorefrontConfig, options),
  );
  return async (request: NextRequest): Promise<NextResponse> => {
    const store = await config.get();
    if (!store) return unavailable();
    const response = pageOf(store.config, request);
    const { pathname } = request.nextUrl;
    for (const [name, value] of store.headers(pathname)) response.headers.set(name, value);
    return response;
  };
}

/** @param config The config. @param options The security policy. @returns What each page needs. */
function prepare(config: StorefrontConfig, options: SecurityPolicyOptions) {
  const policy = securityPolicy(config, options);
  const permissions = permissionsPolicy(config);
  const formats = config.modules.flatMap(({ family, pageLabels }) =>
    family === "cdn" && pageLabels ? [pageLabels] : [],
  );
  const isLocal = config.identity.domain.startsWith("localhost");
  return {
    config,
    headers: (pathname: string): [string, string][] => [
      ["Content-Security-Policy", policy],
      ["Permissions-Policy", permissions],
      ...formats.map(
        ({ header, separator }) => [header, labelsOf(pathname).join(separator)] as [string, string],
      ),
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

/** @param config The languages. @param request A request. @returns The page, or the way to it. */
function pageOf(config: StorefrontConfig, request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  const { locale, path } = readAddress(config, pathname);
  const shown = publicPath(config, locale, path);
  if (shown !== pathname) {
    const response = NextResponse.redirect(withPath(request, shown), 301);
    // Browsers would keep it for ever, and the store can change its main language.
    response.headers.set("Cache-Control", "public, max-age=3600");
    return response;
  }
  const isChoice = pathname === "/" && config.locales.length > 1;
  const wanted = isChoice ? wantedLocale(config, request) : locale;
  const response =
    wanted === locale
      ? NextResponse.rewrite(withPath(request, `/${locale}${path === "/" ? "" : path}`))
      : NextResponse.redirect(withPath(request, publicPath(config, wanted, "/")));
  // A cache in front of the store would send every visitor to the language of the first one.
  if (isChoice) response.headers.set("Cache-Control", "private, no-store");
  return response;
}

/** @param request A request. @param pathname Another address. @returns It, with the same query. */
function withPath(request: NextRequest, pathname: string): URL {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  return url;
}

/** @param config The languages. @param request A request. @returns The one its visitor prefers. */
function wantedLocale(config: StorefrontConfig, request: NextRequest): string {
  const chosen = request.cookies.get(LOCALE_COOKIE)?.value ?? "";
  return config.locales.includes(chosen)
    ? chosen
    : pickLocale(config, request.headers.get("accept-language"));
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
