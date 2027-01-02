#!/usr/bin/env node
import { rm } from "node:fs/promises";

import { Eleventy } from "@11ty/eleventy";

/**
 * Builds the files of `go.andthen.page`, the host whose links open the app. They go in a folder of
 * their own, because what is in `dist` is served on the app's host.
 */

const OUTPUT = "dist-go";

await rm(OUTPUT, { recursive: true, force: true });
await new Eleventy("go-pages", OUTPUT, {
  configPath: "tools/build/goPages/eleventy.config.ts",
}).write();
