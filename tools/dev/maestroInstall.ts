import { spawnSync } from "node:child_process";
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
import { homedir } from "node:os";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { maestroBinary, maestroDir } from "./cachePaths.ts";

export const MAESTRO_VERSION = "2.13.0";
// From checksums_sha256.txt of the cli-2.13.0 release. Update both together.
const MAESTRO_SHA256 = "ccc536679ed35e3a84b7e9e5c364f2371204c291fb331fec8c00e3e496dda5ff";

/** The Maestro executable of the pinned version, whether or not it is installed yet. */
export function pinnedMaestroBinary(): string {
  return maestroBinary(homedir(), MAESTRO_VERSION);
}

/** Written last, so an install that stopped before it does not count as installed. */
function versionFile(): string {
  return `${maestroDir(homedir(), MAESTRO_VERSION)}/version`;
}

export function isMaestroInstalled(): boolean {
  const file = versionFile();

  return (
    existsSync(pinnedMaestroBinary()) &&
    existsSync(file) &&
    readFileSync(file, "utf8").trim() === MAESTRO_VERSION
  );
}

/**
 * Downloads the pinned Maestro into the shared cache, which every worktree uses, and returns its
 * executable. Does nothing when that version is already there.
 */
export async function ensureMaestro(): Promise<string> {
  if (isMaestroInstalled()) {
    return pinnedMaestroBinary();
  }

  const finalDir = maestroDir(homedir(), MAESTRO_VERSION);
  // Unpacked here and renamed to finalDir last, so an interrupted install leaves no half-made
  // finalDir. The process ID keeps two installs from different worktrees apart.
  const stagingDir = `${finalDir}.staging-${process.pid.toString()}`;
  const zip = `${stagingDir}/maestro-${MAESTRO_VERSION}.zip`;
  const unpacked = `${stagingDir}/unpacked`;
  const url = `https://github.com/mobile-dev-inc/maestro/releases/download/cli-${MAESTRO_VERSION}/maestro.zip`;

  rmSync(stagingDir, { recursive: true, force: true });
  mkdirSync(unpacked, { recursive: true });

  try {
    const response = await fetch(url);
    if (!response.ok || response.body === null) {
      throw new Error(`Downloading ${url} failed with status ${response.status.toString()}`);
    }
    await pipeline(Readable.fromWeb(response.body), createWriteStream(zip));

    const actual = createHash("sha256").update(readFileSync(zip)).digest("hex");
    if (actual !== MAESTRO_SHA256) {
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

    writeFileSync(`${unpacked}/version`, MAESTRO_VERSION);
    mkdirSync(dirname(finalDir), { recursive: true });
    rmSync(finalDir, { recursive: true, force: true });
    renameSync(unpacked, finalDir);
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }

  console.log(`Maestro ${MAESTRO_VERSION} installed in ${finalDir}`);

  return pinnedMaestroBinary();
}

/**
 * The environment for a Maestro run. Maestro reports usage by default, prints a notice that
 * promotes `maestro test --analyze`, and nags about newer versions; none belongs in a test run,
 * and the pinned version changes only with the checksum above.
 */
export function maestroEnvironment(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    MAESTRO_CLI_NO_ANALYTICS: "1",
    MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: "true",
    MAESTRO_DISABLE_UPDATE_CHECK: "true",
  };
}
