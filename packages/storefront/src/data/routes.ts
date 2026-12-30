import type { ShopModule } from "../shop.js";
import type { CookieKey, SessionKey } from "./cookies.js";

/** A route of the browser that maps straight to one of the backend. */
export interface ForwardedRoute {
  method: "GET" | "POST" | "DELETE";
  /** The backend's route; `:name` parts come from the browser's route. */
  to: string;
  /** Whose session is needed. */
  session?: Extract<CookieKey, "customer" | SessionKey>;
  /** The session that it opens: the answer is `{ token, days }`, which the browser never sees. */
  opens?: SessionKey;
  /** A public form, protected from robots. */
  form?: boolean;
  /** Largest body in bytes, when the usual limit is too small. */
  maxBody?: number;
}

const post = (to: string, options: Partial<ForwardedRoute> = {}): ForwardedRoute => ({
  method: "POST",
  to: `/store/${to}`,
  ...options,
});
const customer = { session: "customer" } as const;

/** Those of the core. What is neither here nor in a module is refused. */
export const FORWARDED_ROUTES: Readonly<Record<string, ForwardedRoute>> = {
  "GET delivery-estimate": { method: "GET", to: "/store/delivery-estimate" },
  "POST consent": post("consent"),
  "POST contacts": post("contacts", { form: true }),
  "POST contact-messages": post("contact-messages", { form: true }),
  "POST order-status": post("order-status"),
  "POST order-status/documents": post("order-status/documents"),
  "POST withdrawals": post("withdrawals"),
  "POST withdrawals/lookup": post("withdrawals/lookup"),
  "POST privacy-requests": post("privacy-requests", { form: true }),
  "POST privacy-requests/confirm": post("privacy-requests/confirm"),
  "POST sign-in": post("sign-in", { form: true }),
  "DELETE cards/:id": { method: "DELETE", to: "/store/cards/:id", ...customer },
  "POST account/addresses": post("account/addresses", customer),
  "POST account/addresses/:id": post("account/addresses/:id", customer),
  "DELETE account/addresses/:id": {
    method: "DELETE",
    to: "/store/account/addresses/:id",
    ...customer,
  },
  "POST one-click": post("one-click", customer),
  "POST one-click/:id/pay": post("one-click/:id/pay", customer),
};

/**
 * List the routes of a module, as the browser calls them. While the module is off, the backend
 * answers that they do not exist.
 *
 * @param module The module.
 * @returns Its routes, by `METHOD path`.
 */
export function routesOf({ folder, entry }: ShopModule): Record<string, ForwardedRoute> {
  const own = `session:${folder}` as const;
  return Object.fromEntries(
    Object.entries(entry.routes ?? {}).map(([key, { session, isSignIn, isForm, maxBody }]) => {
      const [method, path = "/"] = key.split(" ") as [ForwardedRoute["method"], string];
      const address = `${folder}${path === "/" ? "" : path}`;
      return [
        `${method} ${address}`,
        {
          ...{ method, to: `/store/${address}`, form: isForm, maxBody },
          session: session === "own" ? own : session,
          ...(isSignIn && { opens: own }),
        },
      ];
    }),
  );
}

interface RouteMatch<T> {
  route: T;
  params: Record<string, string>;
}

/**
 * Find the route of a request. A route without parameters wins over one with.
 *
 * @param routes The routes, by `METHOD path`.
 * @param method The request's method.
 * @param path The request's path, without slashes at its ends.
 * @returns The route and its parameters, or null.
 */
export function matchRoute<T>(
  routes: Readonly<Record<string, T>>,
  method: string,
  path: string,
): RouteMatch<T> | null {
  const exact = routes[`${method} ${path}`];
  if (exact) return { route: exact, params: {} };
  const parts = path.split("/");
  for (const [key, route] of Object.entries(routes)) {
    const [routeMethod, pattern] = key.split(" ") as [string, string];
    const names = pattern.split("/");
    if (routeMethod !== method || names.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const isMatch = names.every((name, index) => {
      const part = parts[index]!;
      if (!name.startsWith(":")) return name === part;
      params[name.slice(1)] = part;
      // Ids and handles only: a part can never lead to another route.
      return /^[A-Za-z0-9_-]{1,128}$/.test(part);
    });
    if (isMatch) return { route, params };
  }
  return null;
}
