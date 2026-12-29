import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Where the core answers while someone works on the admin. */
const CORE = process.env.CORE_URL ?? "http://localhost:9000";

export default defineConfig({
  base: "/app/",
  plugins: [react(), tailwindcss()],
  build: { outDir: "../dist/admin", emptyOutDir: true },
  server: {
    port: 5174,
    proxy: Object.fromEntries(
      ["/admin", "/auth", "/static"].map((path) => [
        path,
        // The core only answers the pages that it serves itself.
        { target: CORE, headers: { origin: new URL(CORE).origin } },
      ]),
    ),
  },
});
