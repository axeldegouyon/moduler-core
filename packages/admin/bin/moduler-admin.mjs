#!/usr/bin/env node
import { runAdminCommand } from "../dist/build.js";

await runAdminCommand(process.argv[2]);
