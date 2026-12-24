import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  bundleArgs,
  bundleEnvironment,
  bundlePath,
  isReleaseApp,
  releaseBundleProblems,
  signArgs,
  updatesOffArgs,
} from "./releaseApp.ts";

const ORIGIN = "https://localhost:8443";
const HERMES = [0xc6, 0x1f, 0xbc, 0x03];

const bundle = (start: number[], text: string): Uint8Array =>
  Uint8Array.from([...start, ...new TextEncoder().encode(text)]);

const release = `__TamaguiNativeStyle12 ${ORIGIN}`;

describe("releaseBundleProblems", () => {
  it("accepts a release bundle", () => {
    expect(releaseBundleProblems(bundle(HERMES, release), ORIGIN)).toEqual([]);
  });

  // Each of these hides the faults the release run is for, and the flows would still pass.
  it.each([
    ["plain JavaScript", bundle([0, 0, 0, 0], release), "Hermes"],
    ["development code", bundle(HERMES, `${release} devDeviceToken`), "devDeviceToken"],
    ["Tamagui's compiler off", bundle(HERMES, ORIGIN), "Tamagui"],
    ["another Worker", bundle(HERMES, "__TamaguiNativeStyle12 https://example.com"), ORIGIN],
  ])("names %s", (_name, content, named) => {
    const problems = releaseBundleProblems(content, ORIGIN);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(named);
  });

  it("names every problem at once", () => {
    expect(releaseBundleProblems(bundle([], "devDeviceToken"), ORIGIN)).toHaveLength(4);
  });
});

describe("isReleaseApp", () => {
  it("goes by the JavaScript inside the app", () => {
    const app = mkdtempSync(join(tmpdir(), "release-app-"));
    try {
      expect(isReleaseApp(app)).toBe(false);
      writeFileSync(bundlePath(app), "");
      expect(isReleaseApp(app)).toBe(true);
    } finally {
      rmSync(app, { recursive: true, force: true });
    }
  });
});

describe("the command lines", () => {
  it("compile the JavaScript and its assets into the app", () => {
    const args = bundleArgs("/x/Andthen.app");

    expect(args[args.indexOf("--dev") + 1]).toBe("false");
    expect(args[args.indexOf("--bytecode") + 1]).toBe("true");
    expect(args[args.indexOf("--bundle-output") + 1]).toBe("/x/Andthen.app/main.jsbundle");
    expect(args[args.indexOf("--assets-dest") + 1]).toBe("/x/Andthen.app");
  });

  it("switch updates off and sign the app itself", () => {
    expect(updatesOffArgs("/x/Andthen.app").at(-1)).toBe("/x/Andthen.app/Expo.plist");
    expect(signArgs("/x/Andthen.app").at(-1)).toBe("/x/Andthen.app");
  });
});

describe("bundleEnvironment", () => {
  it("is production, with the local Worker, its own cache and no NODE_PATH", () => {
    const caller = {
      HOME: "/home/me",
      NODE_ENV: "development",
      NODE_PATH: "/hoisted",
      TMPDIR: "/shared",
    };

    expect(bundleEnvironment(caller, ORIGIN, "/own")).toEqual({
      HOME: "/home/me",
      NODE_ENV: "production",
      NODE_PATH: undefined,
      TMPDIR: "/own",
      EXPO_PUBLIC_API_ORIGIN: ORIGIN,
    });
  });
});
