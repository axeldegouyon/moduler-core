#!/usr/bin/env node
import { checkThemes } from "./check-themes.js";

const HELP = `Checks every theme of a store: each part can be drawn, the variables have a value,
the links that the law asks for are there, the emails show everything they hold, and the scripts
for the database are there.

Usage, from the root of the store, or from the folder of one theme:
  theme-testkit [folder of the store or of the theme]`;

const [folder = process.cwd()] = process.argv.slice(2);
if (folder === "help" || folder.startsWith("-")) {
  console.log(HELP);
} else {
  try {
    if (!(await checkThemes(folder))) process.exitCode = 1;
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
