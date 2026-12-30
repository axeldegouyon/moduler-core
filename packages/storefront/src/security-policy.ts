import type { BaseConfig, Origins } from "@moduler/contracts";

export interface SecurityPolicyOptions {
  /** Whether this is the development server, which needs `eval`. */
  isDevelopment?: boolean;
  /** The hosts of the pictures that are not on the store's own domain. */
  imageHosts?: readonly string[];
}

/**
 * Build the content security policy of a page.
 *
 * @param config The store config, whose modules say which third parties they need.
 * @param options Whether this is the development server, and where pictures come from.
 * @returns The value of `Content-Security-Policy`.
 */
export function securityPolicy(
  config: Pick<BaseConfig, "modules">,
  options: SecurityPolicyOptions = {},
): string {
  const from = (kind: keyof Origins) =>
    config.modules.flatMap(({ origins }) => origins[kind] ?? []);
  const frames = from("frame");
  const images = (options.imageHosts ?? []).map((host) =>
    host.startsWith("localhost") ? `http://${host}` : `https://${host}`,
  );
  const policy: Record<string, readonly string[]> = {
    "default-src": ["'self'"],
    // Static pages cannot carry a nonce, and Next starts them with inline scripts.
    "script-src": [
      "'self'",
      "'unsafe-inline'",
      ...(options.isDevelopment ? ["'unsafe-eval'"] : []),
      ...from("script"),
    ],
    "style-src": ["'self'", "'unsafe-inline'", ...from("style")],
    "img-src": ["'self'", "data:", "blob:", ...images, ...from("image")],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...from("connect")],
    "frame-src": frames.length > 0 ? frames : ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(policy)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

/**
 * Build the policy that says what a page may ask of the browser. Only the payments of the store may
 * open a wallet, such as Apple Pay.
 *
 * @param config The store config, with its modules.
 * @returns The value of the header.
 */
export function permissionsPolicy(config: Pick<BaseConfig, "modules">): string {
  const wallets = config.modules
    .filter(({ family }) => family === "payment")
    .flatMap(({ origins }) => origins.script ?? []);
  const payment = ["self", ...wallets.map((origin) => `"${origin}"`)].join(" ");
  return `camera=(), microphone=(), geolocation=(), payment=(${payment})`;
}
