import { fileURLToPath } from "node:url";

import { buildSync } from "esbuild";

const ENTRIES_DIR = fileURLToPath(new URL("../../e2e/store-app/entries/", import.meta.url));

/** The entries Maestro runs, by the name a flow calls them with. */
const ENTRIES = ["new-writer", "second-writer"];

/**
 * Bundles the entries in `e2e/store-app/entries/` into one JavaScript file each in `outdir`, for
 * Maestro's `runScript`. Maestro's engine (GraalJS) is not a browser and not Node, so each bundle
 * is a classic script (`iife`, which also refuses top-level await) for `platform: "neutral"`,
 * where esbuild fails the build on a Node built-in instead of leaving the import in.
 */
export function buildMaestroScripts(outdir: string): void {
  buildSync({
    entryPoints: ENTRIES.map((name) => `${ENTRIES_DIR}${name}.ts`),
    outdir,
    bundle: true,
    format: "iife",
    platform: "neutral",
    mainFields: ["module", "main"],
    target: "es2020",
    logLevel: "warning",
  });
}
