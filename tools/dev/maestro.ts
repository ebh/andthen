#!/usr/bin/env node
// `pnpm maestro:install` downloads the pinned Maestro CLI into .maestro-cli/, like `pnpm e2e:install`
// does for Playwright's browser, so nothing is installed machine-wide. `pnpm maestro [args]` runs
// that binary; with no arguments it runs every flow in e2e/store-app/ against the Worker in API_ORIGIN.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

import { buildMaestroScripts } from "../build/maestroScripts.ts";
import { apiOrigin, maestroArguments } from "./maestroCommand.ts";

const MAESTRO_VERSION = "2.13.0";
// From checksums_sha256.txt of the cli-2.13.0 release. Update both together.
const MAESTRO_SHA256 = "ccc536679ed35e3a84b7e9e5c364f2371204c291fb331fec8c00e3e496dda5ff";

const cliDir = fileURLToPath(new URL("../../.maestro-cli/", import.meta.url));
// Unpacked here and renamed to cliDir last, so an interrupted install leaves no half-made cliDir.
const stagingDir = fileURLToPath(new URL("../../.maestro-cli.staging/", import.meta.url));
const binary = fileURLToPath(new URL("../../.maestro-cli/maestro/bin/maestro", import.meta.url));
const versionFile = fileURLToPath(new URL("../../.maestro-cli/version", import.meta.url));
const flowsDir = fileURLToPath(new URL("../../e2e/store-app/", import.meta.url));
const scriptsDir = fileURLToPath(new URL("../../e2e/store-app/scripts/", import.meta.url));
const outputDir = fileURLToPath(new URL("../../.maestro-output/", import.meta.url));

const [command, ...rest] = process.argv.slice(2);
if (command === "install") {
  await install();
} else {
  run(command === undefined ? [] : [command, ...rest]);
}

async function install(): Promise<void> {
  const zip = `${stagingDir}maestro-${MAESTRO_VERSION}.zip`;
  const unpacked = `${stagingDir}unpacked`;
  const url = `https://github.com/mobile-dev-inc/maestro/releases/download/cli-${MAESTRO_VERSION}/maestro.zip`;

  rmSync(stagingDir, { recursive: true, force: true });
  mkdirSync(unpacked, { recursive: true });

  const response = await fetch(url);
  if (!response.ok || response.body === null) {
    throw new Error(`Downloading ${url} failed with status ${response.status.toString()}`);
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(zip));

  const actual = sha256(zip);
  if (actual !== MAESTRO_SHA256) {
    rmSync(stagingDir, { recursive: true, force: true });
    throw new Error(`Checksum mismatch for ${url}: expected ${MAESTRO_SHA256}, got ${actual}`);
  }

  // macOS ships unzip, and the zip needs no other tool; a zip library would be a new dependency.
  const unzip = spawnSync("unzip", ["-q", zip, "-d", unpacked], { stdio: "inherit" });
  if (unzip.error !== undefined) {
    throw new Error(`Could not run unzip, which the install needs: ${unzip.error.message}`);
  }
  if (unzip.status !== 0) {
    throw new Error(`unzip failed with status ${String(unzip.status)}`);
  }

  rmSync(cliDir, { recursive: true, force: true });
  renameSync(unpacked, cliDir);
  // Written last, so an install that stopped before this point does not count as installed.
  writeFileSync(versionFile, MAESTRO_VERSION);
  rmSync(stagingDir, { recursive: true, force: true });
  console.log(`Maestro ${MAESTRO_VERSION} installed in .maestro-cli/`);
}

function run(args: string[]): void {
  if (!existsSync(binary) || installedVersion() !== MAESTRO_VERSION) {
    fail(
      `Maestro ${MAESTRO_VERSION} is not installed (found ${installedVersion() ?? "none"}). Run \`pnpm maestro:install\` first.`,
    );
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

  const child = spawn(binary, maestroArgs, {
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
    fail(`Could not start Maestro (${binary}): ${error.message}`);
  });
  child.on("exit", (code) => {
    process.exit(code ?? 1);
  });
}

function installedVersion(): string | undefined {
  return existsSync(versionFile) ? readFileSync(versionFile, "utf8").trim() : undefined;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}
