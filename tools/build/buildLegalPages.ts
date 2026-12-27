#!/usr/bin/env node
import { stat } from "node:fs/promises";

import { Eleventy } from "@11ty/eleventy";

import { legalPages, type LegalPage } from "../../src/shared/legalPages.ts";

/**
 * Turns every legal document's Markdown into a static page under `dist/legal/`. Runs after
 * `expo export` as part of `pnpm build`.
 *
 * The build fails if an expected page is missing or empty, because Cloudflare's single-page
 * fallback would answer a missing page with `index.html` and a 200.
 */

const DIST = "dist";

await new Eleventy("tools/build/legalPages", DIST, {
  configPath: "tools/build/legalPages/eleventy.config.ts",
}).write();

const pages = legalPages();

await Promise.all(pages.map(expectNotEmpty));
console.log(`${DIST}/legal: wrote ${pages.length.toString()} pages`);

async function expectNotEmpty({ file }: LegalPage): Promise<void> {
  if ((await stat(`${DIST}/${file}`)).size === 0) {
    throw new Error(`${DIST}/${file} is empty`);
  }
}
