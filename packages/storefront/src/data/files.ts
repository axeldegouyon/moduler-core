/** The name of a file, in its folder: neither hidden, nor above it. */
const FILE = /^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/;

/**
 * Build the handler of `/static/[...path]`: it shows the pictures the backend keeps on its
 * disk, and nothing else.
 *
 * @param backendUrl Where the backend is.
 * @returns The handler.
 */
export function fileHandler(backendUrl: string): (request: Request) => Promise<Response> {
  return async (request) => {
    const [, name = ""] = new URL(request.url).pathname.split(/^.*?\/static\//);
    if (!FILE.test(name)) return NOT_FOUND();
    const file = await fetch(`${backendUrl}/static/${name}`, {
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!file) return new Response(null, { status: 503 });
    const type = file.headers.get("content-type") ?? "";
    if (!file.ok || !type.startsWith("image/")) return NOT_FOUND();
    return new Response(file.body, {
      headers: {
        "content-type": type,
        "cache-control": "public, max-age=31536000, immutable",
        // An SVG file opened on its own must not run scripts.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        "x-content-type-options": "nosniff",
      },
    });
  };
}

const NOT_FOUND = () => new Response(null, { status: 404 });
