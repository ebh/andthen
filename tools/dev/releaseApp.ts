import { existsSync } from "node:fs";

import { DEV_DEVICE_TOKEN_PARAM } from "../../src/shared/devDeviceTokenLink.ts";

/**
 * How `pnpm dev:ios --release` turns the release shell (`iosCommands.ts`) into the app people
 * install, as near as a simulator allows. docs/verification.md lists what still differs.
 */

/**
 * The Expo CLI arguments that compile the JavaScript into `appPath`, where Xcode's own bundle phase
 * puts it. They give the bundle an over-the-air update has (`expo export`): production, as Hermes
 * bytecode. `releaseBundleProblems` checks the result.
 */
export function bundleArgs(appPath: string): string[] {
  return [
    "export:embed",
    "--platform",
    "ios",
    "--dev",
    "false",
    "--bytecode",
    "true",
    "--bundle-output",
    bundlePath(appPath),
    "--assets-dest",
    appPath,
  ];
}

/** The compiled JavaScript inside a release app. A development client has no such file. */
export function bundlePath(appPath: string): string {
  return `${appPath}/main.jsbundle`;
}

/** Whether the app at `appPath` is a release build, by the JavaScript it carries. */
export function isReleaseApp(appPath: string): boolean {
  return existsSync(bundlePath(appPath));
}

/**
 * The environment the bundle is compiled in.
 *
 * - `workerOrigin` takes the place of the plain http origin in `.env`, which a release build refuses.
 * - An empty `TMPDIR` of its own gives Metro an empty cache. A shared one has served a stale bundle
 *   (docs/constraints.md), and clearing it would slow down every other Metro on the machine.
 * - `NODE_PATH`, which `pnpm run` sets, hides a missing dependency that Xcode's bundle phase would
 *   meet (docs/constraints.md, `metro-resolver`).
 */
export function bundleEnvironment(
  env: NodeJS.ProcessEnv,
  workerOrigin: string,
  temporaryFolder: string,
): NodeJS.ProcessEnv {
  return {
    ...env,
    NODE_ENV: "production",
    NODE_PATH: undefined,
    TMPDIR: temporaryFolder,
    EXPO_PUBLIC_API_ORIGIN: workerOrigin,
  };
}

/** The first bytes of a Hermes bytecode file. */
const HERMES_MAGIC = Buffer.from([0xc6, 0x1f, 0xbc, 0x03]);

/** The name Tamagui's compiler gives each style it takes out of a component. */
const TAMAGUI_COMPILED_STYLE = "__TamaguiNativeStyle";

/**
 * How `bundle` differs from the JavaScript of a release build, one line each. The run is worth
 * nothing if it quietly tests a development bundle, so a changed default in Expo or Tamagui has to
 * fail it.
 */
export function releaseBundleProblems(bundle: Uint8Array, workerOrigin: string): string[] {
  const content = Buffer.from(bundle.buffer, bundle.byteOffset, bundle.length);

  return [
    { broken: !content.subarray(0, 4).equals(HERMES_MAGIC), problem: "It is not Hermes bytecode." },
    {
      broken: content.includes(DEV_DEVICE_TOKEN_PARAM),
      problem: `It contains "${DEV_DEVICE_TOKEN_PARAM}", which only a development bundle has.`,
    },
    {
      broken: !content.includes(TAMAGUI_COMPILED_STYLE),
      problem: "Tamagui's compiler did not run on it.",
    },
    {
      broken: !content.includes(workerOrigin),
      problem: `It does not contain ${workerOrigin}, the address of the local Worker.`,
    },
  ].flatMap(({ broken, problem }) => (broken ? [problem] : []));
}

/**
 * `PlistBuddy` arguments that switch over-the-air updates off in the copy. It carries the store
 * app's update address, so a downloaded update could replace the JavaScript under test.
 */
export function updatesOffArgs(appPath: string): string[] {
  return ["-c", "Set :EXUpdatesEnabled false", `${appPath}/Expo.plist`];
}

/** `codesign` arguments that sign the changed copy ad hoc again, keeping what it is entitled to. */
export function signArgs(appPath: string): string[] {
  return [
    "--force",
    "--sign",
    "-",
    "--preserve-metadata=identifier,entitlements,flags",
    "--generate-entitlement-der",
    appPath,
  ];
}
