import { z } from "zod";

import { withoutSimulators, withSimulator, type SimulatorRegistry } from "./simulatorRegistry.ts";

/**
 * The decisions behind `pnpm dev:ios` about which simulator to use: what to create and when a
 * worktree's registered simulator can be reused. The `simctl` calls are in `ios.ts`.
 */

export type DeviceFamily = "iPhone" | "iPad";

export const runtimesSchema = z.object({
  runtimes: z.array(
    z.object({
      identifier: z.string(),
      version: z.string(),
      platform: z.string(),
      isAvailable: z.boolean(),
      supportedDeviceTypes: z.array(
        z.object({ identifier: z.string(), name: z.string(), productFamily: z.string() }),
      ),
    }),
  ),
});

export const devicesSchema = z.object({
  devices: z.record(
    z.string(),
    z.array(
      z.object({
        udid: z.string(),
        name: z.string(),
        state: z.string(),
        isAvailable: z.boolean(),
        deviceTypeIdentifier: z.string().optional(),
      }),
    ),
  ),
});

export type SimDevice = { udid: string; name: string; state: string; family: DeviceFamily | null };

/** What `xcrun simctl create` needs. */
export interface NewSimulator {
  name: string;
  deviceType: string;
  runtime: string;
}

/** The device family a `deviceTypeIdentifier` such as `…SimDeviceType.iPad-Pro-11-inch-M5` names. */
export function familyOfDeviceType(identifier: string | undefined): DeviceFamily | null {
  if (identifier?.includes("SimDeviceType.iPhone") === true) {
    return "iPhone";
  }

  return identifier?.includes("SimDeviceType.iPad") === true ? "iPad" : null;
}

/** The available devices in `simctl list devices -j`, whatever runtime they belong to. */
export function parseDevices(json: unknown): SimDevice[] {
  return Object.values(devicesSchema.parse(json).devices)
    .flat()
    .filter((device) => device.isAvailable)
    .map(({ udid, name, state, deviceTypeIdentifier }) => ({
      udid,
      name,
      state,
      family: familyOfDeviceType(deviceTypeIdentifier),
    }));
}

function versionParts(version: string): number[] {
  return version.split(".").map((part) => Number.parseInt(part, 10) || 0);
}

/** Orders dotted versions numerically, so `26.10` follows `26.5`. */
export function compareVersions(a: string, b: string): number {
  const left = versionParts(a);
  const right = versionParts(b);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }

  return 0;
}

/** The plain model of each family: `iPhone 17` rather than a Pro, Air or small one, and an 11-inch iPad Pro. */
const PREFERRED_MODEL: Record<DeviceFamily, RegExp> = {
  iPhone: /^iPhone \d+$/,
  iPad: /^iPad Pro 11-inch/,
};

/** The numbers in a model's name, as a version: `iPhone 17` is 17, `iPad Pro 11-inch (M5)` is 11.5. */
function modelRank(name: string): string {
  return (name.match(/\d+/g) ?? []).join(".");
}

/**
 * The simulator to create: the newest available iOS runtime, with the newest plain model of
 * `family` that runtime supports. `simctl` does not list device types in any useful order, so the
 * numbers in the names decide. A runtime with no preferred model gets the newest device type of the family.
 */
export function chooseNewSimulator(
  runtimesJson: unknown,
  family: DeviceFamily,
  name: string,
): NewSimulator {
  const runtimes = runtimesSchema
    .parse(runtimesJson)
    .runtimes.filter(({ platform, isAvailable }) => platform === "iOS" && isAvailable)
    .toSorted((a, b) => compareVersions(b.version, a.version));

  const runtime = runtimes.find((candidate) =>
    candidate.supportedDeviceTypes.some((type) => type.productFamily === family),
  );
  if (runtime === undefined) {
    throw new Error(`No available iOS runtime supports an ${family}. Install one in Xcode.`);
  }

  const ofFamily = runtime.supportedDeviceTypes.filter((type) => type.productFamily === family);
  const preferred = ofFamily.filter((type) => PREFERRED_MODEL[family].test(type.name));
  const chosen = (preferred.length > 0 ? preferred : ofFamily)
    .toSorted((a, b) => compareVersions(modelRank(a.name), modelRank(b.name)))
    .at(-1);
  if (chosen === undefined) {
    throw new Error(`No ${family} device type found.`);
  }

  return { name, deviceType: chosen.identifier, runtime: runtime.identifier };
}

/** What to do about the simulator of one worktree. */
export type SimulatorDecision =
  | { action: "reuse"; udid: string }
  /** `delete` lists the worktree's registered simulators to remove first. */
  | { action: "create"; delete: string[] };

/**
 * A worktree keeps one simulator. It is reused when it is still registered, still exists and is
 * the family asked for. Otherwise a new one is created; a registered one of the other family is
 * deleted, and one that no longer exists is only dropped from the registry.
 */
export function decideSimulator(
  registry: SimulatorRegistry,
  worktree: string,
  devices: SimDevice[],
  family: DeviceFamily,
): SimulatorDecision {
  const mine = registry.simulators.filter((simulator) => simulator.worktree === worktree);
  const existing = mine
    .map(({ udid }) => devices.find((device) => device.udid === udid))
    .filter((device) => device !== undefined);

  const match = existing.find((device) => device.family === family);
  if (match !== undefined) {
    return { action: "reuse", udid: match.udid };
  }

  return { action: "create", delete: existing.map(({ udid }) => udid) };
}

/** The registry after `worktree` has made `udid`: its earlier entries are replaced by it. */
export function registerSimulator(
  registry: SimulatorRegistry,
  worktree: string,
  udid: string,
): SimulatorRegistry {
  const earlier = registry.simulators
    .filter((simulator) => simulator.worktree === worktree)
    .map((simulator) => simulator.udid);

  return withSimulator(withoutSimulators(registry, earlier), { udid, worktree });
}

/** The simulator's name: the worktree's folder name, so a list of simulators says whose each is. */
export function simulatorName(worktree: string): string {
  const folder = worktree.split("/").findLast((part) => part !== "") ?? "worktree";

  return `andthen-${folder}`;
}
