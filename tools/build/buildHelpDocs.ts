#!/usr/bin/env node
import { readdir, stat } from "node:fs/promises";

import { Eleventy } from "@11ty/eleventy";

/**
 * Turns `help-docs/*.md` into static pages under `dist/docs/`. Runs after `expo export` as part of
 * `pnpm build`.
 *
 * The build fails if a doc has no page, because Cloudflare's single-page fallback would answer the
 * missing address with `index.html` and a 200.
 */

await new Eleventy("help-docs", "dist", {
  configPath: "tools/build/helpDocs/eleventy.config.ts",
}).write();

const sources = (await readdir("help-docs")).filter((file) => file.endsWith(".md"));

await Promise.all(sources.map(expectPage));
console.log(`dist/docs: wrote ${sources.length.toString()} pages`);

async function expectPage(source: string): Promise<void> {
  const page = `dist/docs/${source.replace(/\.md$/, ".html")}`;

  if ((await stat(page)).size === 0) {
    throw new Error(`${page} is empty`);
  }
}
