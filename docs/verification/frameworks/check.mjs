import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { loadConfigFromFile } from "vite";

const require = createRequire(import.meta.url);
// This internal Next.js entry is specific to the version in the report.
const loadConfig = require("next/dist/server/config").default;
const { PHASE_PRODUCTION_BUILD } = require("next/constants");
const next = await loadConfig(PHASE_PRODUCTION_BUILD, process.cwd());
assert.equal(next.basePath, "/preview");
const vite = await loadConfigFromFile({ command: "build", mode: "production" }, "vite.config.ts");
assert.equal(vite?.config.base, "/preview");
console.log("Next.js basePath and Vite base matched /preview");
