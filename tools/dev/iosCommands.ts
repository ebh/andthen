import { z } from "zod";

import { originOf } from "./devPorts.ts";

/**
 * The command lines and values behind `pnpm dev:ios`, kept apart from `ios.ts`, which runs them.
 */

export const APP_ID = "page.andthen.app";

export const DEV_SCHEME = "andthen";

export interface DevIosOptions {
  ipad: boolean;
  keep: boolean;
}

export const DEV_IOS_USAGE = "Usage: pnpm dev:ios [--ipad] [--keep]";

export function parseDevIosArgs(args: string[]): DevIosOptions {
  const unknown = args.filter((arg) => arg !== "--ipad" && arg !== "--keep");
  if (unknown.length > 0) {
    throw new Error(`Unknown argument ${unknown.join(", ")}. ${DEV_IOS_USAGE}`);
  }

  return { ipad: args.includes("--ipad"), keep: args.includes("--keep") };
}

const fingerprintSchema = z.object({ hash: z.string().min(1) });

/** The native fingerprint in the JSON that `expo-updates fingerprint:generate` prints. */
export function parseFingerprint(output: string): string {
  return fingerprintSchema.parse(JSON.parse(output)).hash;
}

/** `pnpm` arguments that make the `ios/` project from the Expo config. `--clean` drops an old one. */
export function prebuildArgs(): string[] {
  return ["exec", "expo", "prebuild", "--platform", "ios", "--clean"];
}

/**
 * The `xcodebuild` arguments for a Debug build any simulator can run: not tied to one device, one
 * architecture (the host's), and signed ad hoc. The simulator needs no certificate, but an unsigned
 * app has no entitlements, and `expo-secure-store` fails without the keychain one.
 */
export function xcodebuildArgs(derivedData: string, architecture: string): string[] {
  return [
    "-workspace",
    "ios/Andthen.xcworkspace",
    "-scheme",
    "Andthen",
    "-configuration",
    "Debug",
    "-destination",
    "generic/platform=iOS Simulator",
    "-derivedDataPath",
    derivedData,
    `ARCHS=${architecture === "x64" ? "x86_64" : "arm64"}`,
    "ONLY_ACTIVE_ARCH=NO",
    "CODE_SIGN_IDENTITY=-",
    "build",
  ];
}

/** Where `xcodebuildArgs` leaves the app, inside the derived data folder. */
export function builtAppPath(derivedData: string): string {
  return `${derivedData}/Build/Products/Debug-iphonesimulator/Andthen.app`;
}

/** The link that makes the development client load the bundle from the Metro server on `metroPort`. */
export function devClientLink(metroPort: number): string {
  return `${DEV_SCHEME}://expo-development-client/?url=${encodeURIComponent(originOf(metroPort))}`;
}

/** The arguments of `xcrun simctl`. */
export function createSimulatorArgs(name: string, deviceType: string, runtime: string): string[] {
  return ["create", name, deviceType, runtime];
}
