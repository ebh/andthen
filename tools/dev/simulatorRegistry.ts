import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";

import { cacheDir } from "./cachePaths.ts";

/**
 * The simulators a worktree made, so `pnpm dev:clean` can delete the ones whose worktree is gone.
 * The tool that makes a simulator writes an entry here; `dev:clean` reads them. The file lives
 * outside the repository, in the user's cache folder.
 */
export const simulatorRegistrySchema = z.strictObject({
  simulators: z.array(
    z.strictObject({
      /** The simulator's device ID, as `xcrun simctl list` shows it. */
      udid: z.string().min(1),
      /** The absolute path of the worktree that made it. */
      worktree: z.string().min(1),
    }),
  ),
});

export type SimulatorRegistry = z.infer<typeof simulatorRegistrySchema>;

export type RegisteredSimulator = SimulatorRegistry["simulators"][number];

/** `~/Library/Caches/andthen/simulators.json`. */
export function simulatorRegistryPath(home: string): string {
  return `${cacheDir(home)}/simulators.json`;
}

export function parseSimulatorRegistry(text: string): SimulatorRegistry {
  return simulatorRegistrySchema.parse(JSON.parse(text));
}

export function serialiseSimulatorRegistry(registry: SimulatorRegistry): string {
  return `${JSON.stringify(registry, null, 2)}\n`;
}

/** Adds `simulator`, replacing an entry with the same device ID. */
export function withSimulator(
  registry: SimulatorRegistry,
  simulator: RegisteredSimulator,
): SimulatorRegistry {
  return {
    simulators: [...registry.simulators.filter(({ udid }) => udid !== simulator.udid), simulator],
  };
}

export function withoutSimulators(registry: SimulatorRegistry, udids: string[]): SimulatorRegistry {
  return { simulators: registry.simulators.filter(({ udid }) => !udids.includes(udid)) };
}

/** The registry at `path`, or null when the file does not exist. A file that is not valid throws. */
export function readSimulatorRegistry(path: string): SimulatorRegistry | null {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }

  return parseSimulatorRegistry(text);
}

/**
 * Writes a temporary file beside the registry and renames it into place, so a run that reads the
 * registry while another writes it sees the old file or the new one, never half of one.
 */
export function writeSimulatorRegistry(path: string, registry: SimulatorRegistry): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid.toString()}.tmp`;
  writeFileSync(temporary, serialiseSimulatorRegistry(registry));
  renameSync(temporary, path);
}
