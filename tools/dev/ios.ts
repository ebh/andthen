#!/usr/bin/env node
import { execFileSync, spawnSync, type SpawnSyncOptions } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

import { builtAppDir } from "./cachePaths.ts";
import { LOCAL_DIR, originOf, parseDevPorts, PORTS_FILE, type DevPorts } from "./devPorts.ts";
import {
  APP_ID,
  builtAppPath,
  createSimulatorArgs,
  devClientLink,
  parseDevIosArgs,
  parseFingerprint,
  prebuildArgs,
  trustCertificateArgs,
  xcodebuildArgs,
  type NativeApp,
} from "./iosCommands.ts";
import { CERTIFICATE_FILE, httpsOriginOf } from "./localHttps.ts";
import { ensureMaestro, maestroEnvironment } from "./maestroInstall.ts";
import { publishFolder } from "./publishFolder.ts";
import {
  bundleArgs,
  bundleEnvironment,
  bundlePath,
  isReleaseApp,
  releaseBundleProblems,
  signArgs,
  updatesOffArgs,
} from "./releaseApp.ts";
import { assertAnswers } from "./serverProbe.ts";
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
 * `pnpm dev:ios [--release] [--ipad] [--keep]`: gets this worktree's simulator to the app, running
 * against the `pnpm dev` in this folder.
 *
 * - One simulator per worktree, made on the first run and kept in the registry that
 *   `pnpm dev:clean` reads.
 * - The development client is built once per native fingerprint and kept in the shared cache, so
 *   a second worktree with the same fingerprint installs the same app.
 * - A clean start unless `--keep` (the simulator is erased, then the app installed), then the
 *   link that points the client at Metro, and a Maestro subflow that taps the dialogs iOS and
 *   the client show.
 * - With `--release`, the app as people install it: a Release build with this checkout's
 *   JavaScript compiled into it, on every run. It never asks Metro for anything.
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

let ports: DevPorts;
try {
  ports = parseDevPorts(readFileSync(`${repoRoot}/${PORTS_FILE}`, "utf8"));
} catch {
  fail(`${PORTS_FILE} is missing or unreadable. Start \`pnpm dev\` in this folder first.`);
}

try {
  await (options.release
    ? assertAnswers("Worker", originOf(ports.worker), "/api/health")
    : assertAnswers("Metro server", originOf(ports.metro), "/status"));
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

const maestro = await ensureMaestro();
const udid = ensureSimulator(options.ipad ? "iPad" : "iPhone");
if (options.release) {
  const app = buildReleaseApp(httpsOriginOf(ports.workerHttps));
  prepareSimulator(udid, options.keep);
  simctl(trustCertificateArgs(udid, `${repoRoot}/${CERTIFICATE_FILE}`));
  trySimctl(["terminate", udid, APP_ID]);
  simctl(["install", udid, app]);
  simctl(["launch", udid, APP_ID]);
  console.log(`The release build of the app is running on simulator ${udid}.`);
} else {
  const app = ensureBuiltApp("development-client");
  prepareSimulator(udid, options.keep);
  installApp(udid, app, options.keep);
  openDevClient(udid, maestro);
  console.log(
    `The app is running on simulator ${udid}, loaded from Metro on port ${ports.metro.toString()}.`,
  );
}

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
    // Read again: another worktree may have registered a simulator while this one was being made.
    const latest = readSimulatorRegistry(registryPath) ?? { simulators: [] };
    writeSimulatorRegistry(registryPath, registerSimulator(latest, repoRoot, simulator));
  }

  return simulator;
}

/**
 * Leaves the simulator booted. Without `--keep` it is erased first: the keychain survives an
 * uninstall, so a Clerk session from an earlier run would stay signed in. This worktree's own
 * simulator is the only one erased.
 */
function prepareSimulator(simulator: string, keep: boolean): void {
  if (!keep) {
    trySimctl(["shutdown", simulator]);
    simctl(["erase", simulator]);
  }
  // Boots the simulator if it is not booted, and returns once it has finished booting.
  simctl(["bootstatus", simulator, "-b"]);
}

/**
 * The app people install, for this checkout: a copy of the release shell with the JavaScript compiled
 * into it now. The shell itself is shared between worktrees and never changed.
 */
function buildReleaseApp(workerOrigin: string): string {
  const shell = ensureBuiltApp("release-shell");
  const folder = `${repoRoot}/${LOCAL_DIR}/release-app`;
  const app = `${folder}/Andthen.app`;
  const temporaryFolder = `${folder}/tmp`;
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(temporaryFolder, { recursive: true });
  run("ditto", [shell, app]);

  // The root layout imports this CSS file, which a fresh checkout does not have.
  run("node", ["tools/build/ensureGeneratedCss.ts"], { cwd: repoRoot });
  // Run by `node`, not `pnpm exec`, for the reason in docs/constraints.md (`metro-resolver`).
  run("node", ["node_modules/expo/bin/cli", ...bundleArgs(app)], {
    cwd: repoRoot,
    env: bundleEnvironment(process.env, workerOrigin, temporaryFolder),
  });
  const problems = releaseBundleProblems(readFileSync(bundlePath(app)), workerOrigin);
  if (problems.length > 0) {
    fail(`The JavaScript is not what a release build has:\n${problems.join("\n")}`);
  }

  rmSync(temporaryFolder, { recursive: true, force: true });

  run("/usr/libexec/PlistBuddy", updatesOffArgs(app));
  run("codesign", signArgs(app));

  return app;
}

/** `nativeApp` for this checkout's native fingerprint, built when the cache has none. */
function ensureBuiltApp(nativeApp: NativeApp): string {
  const fingerprint = parseFingerprint(
    execFileSync("pnpm", ["-s", "expo-updates", "fingerprint:generate", "--platform", "ios"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
  const folder = builtAppDir(home, nativeApp, fingerprint);
  const cached = `${folder}/Andthen.app`;
  if (existsSync(cached)) {
    console.log(`Using the cached ${nativeApp} for fingerprint ${fingerprint}.`);

    return cached;
  }

  console.log(`Building the ${nativeApp} for fingerprint ${fingerprint} (a few minutes).`);
  const staging = `${folder}.building-${process.pid.toString()}`;
  const derivedData = `${staging}/derived`;
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  try {
    run("pnpm", prebuildArgs());
    run("xcodebuild", xcodebuildArgs(nativeApp, derivedData, process.arch), { cwd: repoRoot });
    run("ditto", [builtAppPath(nativeApp, derivedData), `${staging}/Andthen.app`]);
    rmSync(derivedData, { recursive: true, force: true });
    publishFolder(staging, folder, () => existsSync(cached));
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }

  return cached;
}

function installApp(simulator: string, appPath: string, keep: boolean): void {
  const installed = trySimctl(["get_app_container", simulator, APP_ID]);
  // An earlier `--release` run leaves a release build, which cannot load from Metro.
  if (keep && installed !== null && !isReleaseApp(installed.trim())) {
    trySimctl(["terminate", simulator, APP_ID]);

    return;
  }
  simctl(["install", simulator, appPath]);
}

function openDevClient(simulator: string, maestroBinary: string): void {
  simctl(["openurl", simulator, devClientLink(ports.metro)]);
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
