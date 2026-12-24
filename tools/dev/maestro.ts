#!/usr/bin/env node
// `pnpm maestro:install` downloads the pinned Maestro CLI into ~/Library/Caches/andthen/maestro/, one
// folder per version that every worktree shares, so nothing is installed machine-wide. `pnpm maestro
// [args]` runs that binary; with no arguments it runs every flow in e2e/store-app/ against the Worker in API_ORIGIN.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

import { buildMaestroScripts } from "../build/maestroScripts.ts";
import { originOf, parseDevPorts, PORTS_FILE, type DevPorts } from "./devPorts.ts";
import { APP_ID } from "./iosCommands.ts";
import {
  clearScreenArgs,
  endTestModeArgs,
  isTestRun,
  maestroArguments,
  passedOnVariables,
  resolveApiOrigin,
  runDevices,
  seedVariables,
} from "./maestroCommand.ts";
import {
  ensureMaestro,
  isMaestroInstalled,
  maestroEnvironment,
  MAESTRO_VERSION,
  pinnedMaestroBinary,
} from "./maestroInstall.ts";
import { isReleaseApp } from "./releaseApp.ts";
import { seedStory } from "./seedStory.ts";
import { readSimulatorRegistry, simulatorRegistryPath } from "./simulatorRegistry.ts";

const flowsDir = fileURLToPath(new URL("../../e2e/store-app/", import.meta.url));
const scriptsDir = fileURLToPath(new URL("../../e2e/store-app/scripts/", import.meta.url));
const outputDir = fileURLToPath(new URL("../../.maestro-output/", import.meta.url));

const [command, ...rest] = process.argv.slice(2);
if (command === "install") {
  await ensureMaestro();
} else {
  await run(command === undefined ? [] : [command, ...rest]);
}

async function run(args: string[]): Promise<void> {
  if (!isMaestroInstalled()) {
    fail(`Maestro ${MAESTRO_VERSION} is not installed. Run \`pnpm maestro:install\` first.`);
  }

  const ports = readPorts();
  const simulator = simulatorOfThisWorktree();
  let maestroArgs: string[] = [];
  try {
    const origin = (): string => resolveApiOrigin(process.env["API_ORIGIN"], ports);
    maestroArgs = maestroArguments(args, outputDir, flowsDir, origin, {
      device: simulator,
      variables: isTestRun(args)
        ? { ...passedOnVariables(process.env), ...(await seededVariables(ports, origin)) }
        : {},
    });
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  // The flows run these scripts. They come from the TypeScript in e2e/store-app/entries/.
  buildMaestroScripts(scriptsDir);

  const devices = isTestRun(args) ? runDevices(args, simulator) : [];
  if (isTestRun(args) && devices.length === 0) {
    console.warn(
      "No simulator is named, so iOS's typing tip or its prompt for an app link may cover a flow. Name one with `--device <id>`.",
    );
  }
  for (const device of devices) {
    clearScreenArgs(device, hasReleaseBuild(device)).forEach(simctl);
  }
  const endTestMode = (): void => {
    for (const device of devices) {
      simctl(endTestModeArgs(device));
    }
  };

  const child = spawn(pinnedMaestroBinary(), maestroArgs, {
    stdio: "inherit",
    env: maestroEnvironment(),
  });
  // Ctrl-C reaches Maestro too, so this process only has to outlive it to end test mode.
  process.on("SIGINT", () => undefined);
  process.on("SIGTERM", () => child.kill());
  child.on("error", (error) => {
    endTestMode();
    fail(`Could not start Maestro (${pinnedMaestroBinary()}): ${error.message}`);
  });
  child.on("exit", (code) => {
    endTestMode();
    process.exit(code ?? 1);
  });
}

/** Whether the app installed on `device` is a release build. */
function hasReleaseBuild(device: string): boolean {
  const result = spawnSync("xcrun", ["simctl", "get_app_container", device, APP_ID], {
    encoding: "utf8",
  });

  return result.status === 0 && isReleaseApp(result.stdout.trim());
}

/** Runs `xcrun simctl`. A failure is only reported: the flows can pass without these settings. */
function simctl(args: string[]): void {
  const result = spawnSync("xcrun", ["simctl", ...args], { encoding: "utf8" });
  if (result.status !== 0) {
    console.warn(`xcrun simctl ${args.join(" ")} failed: ${result.stderr}`);
  }
}

/** The `pnpm dev` ports of this folder, or null when `pnpm dev` is not running here. */
function readPorts(): DevPorts | null {
  try {
    return parseDevPorts(readFileSync(PORTS_FILE, "utf8"));
  } catch {
    return null;
  }
}

/** The simulator `pnpm dev:ios` made for this worktree, if any. */
function simulatorOfThisWorktree(): string | undefined {
  const worktree = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    encoding: "utf8",
  }).trim();
  const registry = readSimulatorRegistry(simulatorRegistryPath(homedir()));

  return registry?.simulators.find((simulator) => simulator.worktree === worktree)?.udid;
}

/**
 * A story in the `holder` state and one in the `long` state for the flows that start from one, made
 * on this worktree's own Worker. A run against another Worker (`API_ORIGIN`) has no such stories, so
 * those flows are left without the values and fail where they read them.
 */
async function seededVariables(
  ports: DevPorts | null,
  origin: () => string,
): Promise<Record<string, string>> {
  if (ports === null || origin() !== originOf(ports.worker)) {
    return {};
  }

  const [holder, long] = await Promise.all([seedStory("holder", ports), seedStory("long", ports)]);

  return seedVariables({ holder, long });
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
