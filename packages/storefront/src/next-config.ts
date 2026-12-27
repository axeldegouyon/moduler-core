/**
 * Build the security headers that are the same for every answer of every store. The proxy adds
 * those that depend on the store config, because the config is only known when the store runs.
 *
 * @returns The headers, as Next's `headers()` expects them.
 */
export function securityHeaders(): {
  source: string;
  headers: { key: string; value: string }[];
}[] {
  return [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        {
          key: "Permissions-Policy",
          value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://js.stripe.com")',
        },
      ],
    },
  ];
}
