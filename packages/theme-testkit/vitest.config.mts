import { defineConfig } from "vitest/config";

// The files of `checks/` run on the themes of a store, through the command.
export default defineConfig({ test: { include: ["src/*.test.ts"], testTimeout: 60_000 } });
