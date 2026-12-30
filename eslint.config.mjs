import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["**/dist/", "**/.next/", "**/coverage/", "site/", ".claude/", ".agent/"]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      eqeqeq: "error",
      "no-console": "error",
      // The types of Node.js have them, and the tests give them: only the store would fail.
      "no-restricted-globals": [
        "error",
        ...["require", "module", "exports", "__dirname", "__filename"].map((name) => ({
          name,
          message: "These packages are ES modules, which do not have it.",
        })),
      ],
      // French has narrow spaces, also in the sample pages.
      "no-irregular-whitespace": ["error", { skipTemplates: true }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
  {
    files: ["**/*.tsx"],
    plugins: { "react-hooks": reactHooks },
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "error" },
  },
  {
    // A feature of the core is used through its index.ts. The routes of another one are for app.ts.
    files: ["packages/core/src/*/**"],
    ignores: ["packages/core/src/platform/**", "packages/core/src/i18n/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^\\.\\./(?!platform/)[a-z-]+/(?!index\\.js$|guards\\.js$)",
              message: "Import what a feature gives from its index.js.",
            },
          ],
        },
      ],
    },
  },
  {
    // What every feature stands on knows none of them.
    files: ["packages/core/src/platform/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ regex: "^\\.\\./[a-z-]+/", message: "The platform knows no feature." }] },
      ],
    },
  },
  {
    // The SDK is the only promise made to the modules and to the themes.
    files: ["packages/module-*/**", "packages/theme-*/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^@moduler/(?!sdk$|sdk/|tests/)",
              message: "Import it from @moduler/sdk, or from one of its entries.",
            },
          ],
        },
      ],
    },
  },
  {
    // These work where the core, the admin and the storefront are not installed.
    files: ["index", "service", "browser", "email"].map((name) => `packages/sdk/src/${name}.ts`),
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { regex: "^@moduler/(?!contracts)", message: "This entry only has the contracts." },
          ],
        },
      ],
    },
  },
  {
    // The storefront has no logger: its errors go to the console of the server or the browser.
    files: ["packages/storefront/**"],
    rules: { "no-console": ["error", { allow: ["error"] }] },
  },
  {
    // They talk to people in the terminal.
    files: ["tests/browser/**", "packages/*/bin/**"],
    languageOptions: { globals: { console: "readonly", process: "readonly" } },
    rules: { "no-console": "off" },
  },
  {
    files: ["scripts/**"],
    languageOptions: {
      globals: Object.fromEntries(
        ["console", "crypto", "fetch", "process", "URL"].map((name) => [name, "readonly"]),
      ),
    },
    rules: { "no-console": "off" },
  },
  {
    files: ["**/*.test.ts", "**/*.test.tsx", "**/*.test.fake.ts", "**/*.spec.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  prettier,
);
