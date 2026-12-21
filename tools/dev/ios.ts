#!/usr/bin/env node
import { execFileSync, spawnSync, type SpawnSyncOptions } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

import { builtAppDir } from "./cachePaths.ts";
import { parseDevPorts, PORTS_FILE } from "./devPorts.ts";
import {
  APP_ID,
  builtAppPath,
  createSimulatorArgs,
  devClientLink,
  parseDevIosArgs,
  parseFingerprint,
  prebuildArgs,
  xcodebuildArgs,
} from "./iosCommands.ts";
import { ensureMaestro, maestroEnvironment } from "./maestroInstall.ts";
import {
  chooseNewSimulator,
  decideSimulator,
  parseDevices,
  registerSimulator,
  simulatorName,
} from "./simulatorPlan.ts";
import {
  readSimulatorRegistry,
  simulatorRegistryPath,
  writeSimulatorRegistry,
} from "./simulatorRegistry.ts";

/**
 * `pnpm dev:ios [--ipad] [--keep]`: gets this worktree's simulator to the app, running against
 * the `pnpm dev` in this folder.
 *
 * - One simulator per worktree, made on the first run and kept in the registry that
 *   `pnpm dev:clean` reads.
 * - The development client is built once per native fingerprint and kept in the shared cache, so
 *   a second worktree with the same fingerprint installs the same app.
 * - A clean install unless `--keep`, then the link that points the client at Metro, and a Maestro
 *   subflow that taps the dialogs iOS and the client show.
 * The decisions are in `simulatorPlan.ts` and `iosCommands.ts`.
 */

const home = homedir();
const repoRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const subflow = fileURLToPath(
  new URL("../../e2e/store-app/subflows/open-dev-client.yaml", import.meta.url),
);

let options;
try {
  options = parseDevIosArgs(process.argv.slice(2));
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

let metroPort: number;
try {
  metroPort = parseDevPorts(readFileSync(`${repoRoot}/${PORTS_FILE}`, "utf8")).metro;
} catch {
  fail(`${PORTS_FILE} is missing or unreadable. Start \`pnpm dev\` in this folder first.`);
}

const maestro = await ensureMaestro();
const udid = ensureSimulator(options.ipad ? "iPad" : "iPhone");
const app = ensureBuiltApp();
installApp(udid, app, options.keep);
openDevClient(udid, maestro);
console.log(
  `The app is running on simulator ${udid}, loaded from Metro on port ${metroPort.toString()}.`,
);

function ensureSimulator(family: "iPhone" | "iPad"): string {
  const registryPath = simulatorRegistryPath(home);
  const registry = readSimulatorRegistry(registryPath) ?? { simulators: [] };
  const devices = parseDevices(simctlJson(["list", "devices", "-j"]));
  const decision = decideSimulator(registry, repoRoot, devices, family);

  let simulator: string;
  if (decision.action === "reuse") {
    simulator = decision.udid;
  } else {
    for (const old of decision.delete) {
      console.log(`Deleting simulator ${old}, which is not an ${family}.`);
      trySimctl(["shutdown", old]);
      simctl(["delete", old]);
    }
    const wanted = chooseNewSimulator(
      simctlJson(["list", "runtimes", "-j"]),
      family,
      simulatorName(repoRoot),
    );
    simulator = simctl(createSimulatorArgs(wanted.name, wanted.deviceType, wanted.runtime)).trim();
    console.log(`Created simulator ${wanted.name} (${simulator}).`);
    writeSimulatorRegistry(registryPath, registerSimulator(registry, repoRoot, simulator));
  }

  // Boots the simulator if it is not booted, and returns once it has finished booting.
  simctl(["bootstatus", simulator, "-b"]);

  return simulator;
}

/** The development client for this checkout's native fingerprint, built when the cache has none. */
function ensureBuiltApp(): string {
  const fingerprint = parseFingerprint(
    execFileSync("pnpm", ["-s", "expo-updates", "fingerprint:generate", "--platform", "ios"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
  const cached = `${builtAppDir(home, fingerprint)}/Andthen.app`;
  if (existsSync(cached)) {
    console.log(`Using the cached development client for fingerprint ${fingerprint}.`);

    return cached;
  }

  console.log(`Building the development client for fingerprint ${fingerprint} (a few minutes).`);
  const staging = `${builtAppDir(home, fingerprint)}.building-${process.pid.toString()}`;
  const derivedData = `${staging}/derived`;
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  try {
    run("pnpm", prebuildArgs());
    run("xcodebuild", xcodebuildArgs(derivedData, process.arch), { cwd: repoRoot });
    run("ditto", [builtAppPath(derivedData), `${staging}/Andthen.app`]);
    rmSync(derivedData, { recursive: true, force: true });
    rmSync(builtAppDir(home, fingerprint), { recursive: true, force: true });
    renameSync(staging, builtAppDir(home, fingerprint));
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }

  return cached;
}

function installApp(simulator: string, appPath: string, keep: boolean): void {
  if (keep && trySimctl(["get_app_container", simulator, APP_ID]) !== null) {
    trySimctl(["terminate", simulator, APP_ID]);

    return;
  }
  trySimctl(["uninstall", simulator, APP_ID]);
  simctl(["install", simulator, appPath]);
}

function openDevClient(simulator: string, maestroBinary: string): void {
  simctl(["openurl", simulator, devClientLink(metroPort)]);
  run(maestroBinary, ["--device", simulator, "test", subflow], {
    env: maestroEnvironment(),
  });
}

/** Runs `xcrun simctl` and returns what it printed, or null when it failed. */
function trySimctl(args: string[]): string | null {
  const result = spawnSync("xcrun", ["simctl", ...args], { encoding: "utf8" });

  return result.status === 0 ? result.stdout : null;
}

function simctl(args: string[]): string {
  const result = spawnSync("xcrun", ["simctl", ...args], { encoding: "utf8" });
  if (result.status !== 0) {
    fail(`xcrun simctl ${args.join(" ")} failed:\n${result.stderr}`);
  }

  return result.stdout;
}

function simctlJson(args: string[]): unknown {
  return JSON.parse(simctl(args));
}

function run(command: string, args: string[], spawnOptions: SpawnSyncOptions = {}): void {
  const result = spawnSync(command, args, { stdio: "inherit", ...spawnOptions });
  if (result.status !== 0) {
    fail(`${command} ${args.join(" ")} failed with status ${String(result.status)}`);
  }
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
