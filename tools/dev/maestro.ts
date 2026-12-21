#!/usr/bin/env node
// `pnpm maestro:install` downloads the pinned Maestro CLI into ~/Library/Caches/andthen/maestro/, one
// folder per version that every worktree shares, so nothing is installed machine-wide. `pnpm maestro
// [args]` runs that binary; with no arguments it runs every flow in e2e/store-app/ against the Worker in API_ORIGIN.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { buildMaestroScripts } from "../build/maestroScripts.ts";
import { apiOrigin, maestroArguments } from "./maestroCommand.ts";
import {
  ensureMaestro,
  isMaestroInstalled,
  MAESTRO_VERSION,
  pinnedMaestroBinary,
} from "./maestroInstall.ts";

const flowsDir = fileURLToPath(new URL("../../e2e/store-app/", import.meta.url));
const scriptsDir = fileURLToPath(new URL("../../e2e/store-app/scripts/", import.meta.url));
const outputDir = fileURLToPath(new URL("../../.maestro-output/", import.meta.url));

const [command, ...rest] = process.argv.slice(2);
if (command === "install") {
  await ensureMaestro();
} else {
  run(command === undefined ? [] : [command, ...rest]);
}

function run(args: string[]): void {
  if (!isMaestroInstalled()) {
    fail(`Maestro ${MAESTRO_VERSION} is not installed. Run \`pnpm maestro:install\` first.`);
  }

  let maestroArgs: string[] = [];
  try {
    maestroArgs = maestroArguments(args, outputDir, flowsDir, () =>
      apiOrigin(process.env["API_ORIGIN"]),
    );
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  // The flows run these scripts. They come from the TypeScript in e2e/store-app/entries/.
  buildMaestroScripts(scriptsDir);

  const child = spawn(pinnedMaestroBinary(), maestroArgs, {
    stdio: "inherit",
    // Maestro reports usage by default, and prints a notice that promotes `maestro test
    // --analyze`; neither belongs in a test run.
    env: {
      ...process.env,
      MAESTRO_CLI_NO_ANALYTICS: "1",
      MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: "true",
    },
  });
  child.on("error", (error) => {
    fail(`Could not start Maestro (${pinnedMaestroBinary()}): ${error.message}`);
  });
  child.on("exit", (code) => {
    process.exit(code ?? 1);
  });
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
