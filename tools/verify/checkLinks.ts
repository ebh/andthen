#!/usr/bin/env node
import { findBrokenLinks } from "./brokenLinks.ts";

/** `pnpm links:check`: fails when a page in the built `dist/` has a link that leads nowhere. */
const { linkCount, brokenLinks } = await findBrokenLinks("dist");

if (brokenLinks.length > 0) {
  console.error(["Broken links:", ...brokenLinks.map((link) => `  ${link}`)].join("\n"));
  process.exit(1);
}

console.log(`No broken links: ${linkCount.toString()} checked.`);
