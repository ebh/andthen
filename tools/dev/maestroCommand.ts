import { API_LEVEL } from "../../src/shared/apiLevel.ts";
import { originOf, type DevPorts } from "./devPorts.ts";
import { APP_ID } from "./iosCommands.ts";
import type { SeededStory } from "./seedStory.ts";

/** The origin of the Worker the app under test talks to, as `URL.origin` writes it. */
export function apiOrigin(raw: string | undefined): string {
  if (raw === undefined || raw === "") {
    throw new Error(
      "Set API_ORIGIN to the Worker the installed app talks to, with no path, or start `pnpm dev` in this folder.",
    );
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`API_ORIGIN is not a URL: ${raw}`);
  }
  // The flows' own requests go to the Worker of `pnpm dev` over http, whatever the app under test
  // uses (`localHttps.ts`), so loopback hosts are allowed; the flows match either scheme.
  const isLoopback = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback)) {
    throw new Error(`API_ORIGIN must be an https origin (or http on localhost), got ${raw}`);
  }

  return url.origin;
}

/**
 * The Worker the flows talk to: the one in `API_ORIGIN` when set, else this worktree's own `pnpm dev`
 * Worker from `.local/ports.json`. `ports` is null when `pnpm dev` is not running.
 */
export function resolveApiOrigin(raw: string | undefined, ports: DevPorts | null): string {
  if (raw !== undefined && raw !== "") {
    return apiOrigin(raw);
  }

  return apiOrigin(ports === null ? undefined : originOf(ports.worker));
}

/** Whether `args` run flows, which the values below are for. No arguments runs every flow. */
export function isTestRun(args: string[]): boolean {
  return args.length === 0 || args.includes("test");
}

/**
 * What a flow that starts from a seeded story reads: the story, who opens it, and the other writer.
 * `holder` is a short story and `long` one that runs past the screen; both wait on the phone.
 */
export function seedVariables(seeded: {
  holder: SeededStory;
  long: SeededStory;
}): Record<string, string> {
  return {
    SEED_STORY_ID: seeded.holder.storyId,
    SEED_DEVICE_TOKEN: seeded.holder.deviceToken,
    SEED_OTHER_NAME: seeded.holder.names.other,
    SEED_LONG_STORY_ID: seeded.long.storyId,
    SEED_LONG_DEVICE_TOKEN: seeded.long.deviceToken,
    SEED_LONG_OTHER_NAME: seeded.long.names.other,
  };
}

/** The environment variables of the caller that `pnpm maestro` hands on to the flows. */
export const PASSED_ON_VARIABLES = ["SIGN_IN_EMAIL"] as const;

/** The variables in `env` that flows read, when set and not empty. */
export function passedOnVariables(env: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    PASSED_ON_VARIABLES.flatMap((name) => {
      const value = env[name];

      return value === undefined || value === "" ? [] : [[name, value]];
    }),
  );
}

/**
 * The simulators a run uses: the ones `--device` or `--udid` names, else `fallback`, if any.
 * Maestro takes the flag before and after `test`, and the one after wins.
 */
export function runDevices(args: string[], fallback: string | undefined): string[] {
  const flagAt = args.findLastIndex((argument) => DEVICE_FLAG.test(argument));
  if (flagAt === -1) {
    return fallback === undefined ? [] : [fallback];
  }

  const flag = args[flagAt] ?? "";
  const named = flag.includes("=") ? flag.slice(flag.indexOf("=") + 1) : (args[flagAt + 1] ?? "");

  return named.split(",").filter((device) => device !== "");
}

const DEVICE_FLAG = /^--(device|udid)(=|$)/;

/**
 * `simctl` arguments for the things that can cover the app while a flow runs:
 *
 * - iOS's "Speed up your typing" tip, which a new simulator can show at a first use of the
 *   keyboard. This marks it as already shown.
 * - iOS's "Open in “And then”?" prompt, which a new simulator shows for its first andthen:// link.
 *   On a slow machine it came 18 seconds after the link, and a later flow then answered it and was
 *   sent to the wrong story. This records the answer, where iOS keeps it.
 * - The development build's floating "Tools" button, which stands over the header's right end and
 *   takes the taps meant for the button there. A release build ignores the setting.
 * - React Native's "Downloading…" and "Refreshing…" banner in a development build. Its window fills
 *   the screen and takes every tap until the banner has gone. `IS_TESTING` puts React Native in its
 *   test mode, which leaves the banner out. That mode also skips animations, the text cursor and
 *   LogBox, so a release build, which has no banner, runs without it, as people have it.
 */
export function clearScreenArgs(udid: string, isReleaseBuild: boolean): string[][] {
  return [
    [
      "spawn",
      udid,
      "defaults",
      "write",
      "com.apple.keyboard.preferences",
      "DidShowContinuousPathIntroduction",
      "-bool",
      "true",
    ],
    [
      "spawn",
      udid,
      "defaults",
      "write",
      "com.apple.launchservices.schemeapproval",
      "com.apple.CoreSimulator.CoreSimulatorBridge-->andthen",
      APP_ID,
    ],
    [
      "spawn",
      udid,
      "defaults",
      "write",
      APP_ID,
      "EXDevMenuShowFloatingActionButton",
      "-bool",
      "false",
    ],
    isReleaseBuild
      ? endTestModeArgs(udid)
      : ["spawn", udid, "launchctl", "setenv", "IS_TESTING", "1"],
  ];
}

/** `simctl` arguments that end React Native's test mode for the apps opened from then on. */
export function endTestModeArgs(udid: string): string[] {
  return ["spawn", udid, "launchctl", "unsetenv", "IS_TESTING"];
}

export interface MaestroExtras {
  /** The simulator to run on, unless the arguments already name one. */
  device?: string | undefined;
  /** More `-e` values for the flows. */
  variables?: Record<string, string>;
}

/**
 * The arguments for the Maestro binary. A `test` run gets the output folder and the values the
 * flows read (`API_ORIGIN`, `API_LEVEL`) right after `test`; whatever stands before `test` is
 * Maestro's global options (such as `--udid`) and stays where it is. Any other Maestro command
 * passes through as typed. `origin` is read only when a `test` run needs it. `extras.device` goes
 * before `test` as `--device`, unless the caller gave `--device` or `--udid`.
 */
export function maestroArguments(
  args: string[],
  outputDir: string,
  flowsDir: string,
  origin: () => string,
  extras: MaestroExtras = {},
): string[] {
  const given = args.length === 0 ? ["test", flowsDir] : args;
  const testAt = given.indexOf("test");
  if (testAt === -1) {
    return args;
  }

  const after = given.slice(testAt + 1);
  const hasOutputDir = after.some(
    (argument) => argument === "--test-output-dir" || argument.startsWith("--test-output-dir="),
  );

  const before = given.slice(0, testAt);
  const namesDevice = before.some((argument) => DEVICE_FLAG.test(argument));
  const variables = Object.entries(extras.variables ?? {}).flatMap(([name, value]) => [
    "-e",
    `${name}=${value}`,
  ]);

  return [
    ...before,
    ...(extras.device === undefined || namesDevice ? [] : ["--device", extras.device]),
    "test",
    ...(hasOutputDir ? [] : ["--test-output-dir", outputDir]),
    "-e",
    `API_ORIGIN=${origin()}`,
    "-e",
    `API_LEVEL=${API_LEVEL.toString()}`,
    ...variables,
    ...after,
  ];
}
