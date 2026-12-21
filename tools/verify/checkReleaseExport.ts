#!/usr/bin/env node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { DEV_DEVICE_TOKEN_PARAM } from "../../src/shared/devDeviceTokenLink.ts";
import { filesContaining } from "./releaseExportGuard.ts";

/**
 * `pnpm check:release-export <folder>...`: fails when a release export contains the development
 * link's parameter name. That link sets the app's device token, so a shipped build must not have
 * it. The root layout loads it only under `__DEV__`, which a release bundle drops.
 */
const folders = process.argv.slice(2);
if (folders.length === 0) {
  console.error("Usage: pnpm check:release-export <export folder>...");
  process.exit(2);
}

const found = filesContaining(
  folders
    .flatMap((folder) =>
      readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name)),
    )
    .map((path) => ({ path, content: readFileSync(path) })),
  DEV_DEVICE_TOKEN_PARAM,
);

if (found.length > 0) {
  console.error(
    [
      `A release export contains "${DEV_DEVICE_TOKEN_PARAM}", the development link's parameter:`,
      ...found.map((path) => `  ${path}`),
      "Keep the link's code behind `__DEV__` in src/app/_layout.tsx, and required, not imported.",
    ].join("\n"),
  );
  process.exit(1);
}

console.log(`No release export contains "${DEV_DEVICE_TOKEN_PARAM}".`);
