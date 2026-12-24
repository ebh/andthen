import { describe, expect, it } from "vitest";

import {
  builtAppPath,
  createSimulatorArgs,
  devClientLink,
  parseDevIosArgs,
  parseFingerprint,
  prebuildArgs,
  xcodebuildArgs,
} from "./iosCommands.ts";

describe("parseDevIosArgs", () => {
  it.each([
    [[], { ipad: false, keep: false, release: false }],
    [["--ipad"], { ipad: true, keep: false, release: false }],
    [["--keep"], { ipad: false, keep: true, release: false }],
    [["--release"], { ipad: false, keep: false, release: true }],
    [["--keep", "--ipad", "--release"], { ipad: true, keep: true, release: true }],
  ])("reads %j", (args, options) => {
    expect(parseDevIosArgs(args)).toEqual(options);
  });

  it("refuses an argument it does not know, with the usage", () => {
    expect(() => parseDevIosArgs(["--ipad", "--tablet"])).toThrow(
      "Unknown argument --tablet. Usage: pnpm dev:ios [--release] [--ipad] [--keep]",
    );
  });
});

describe("parseFingerprint", () => {
  it("reads the hash", () => {
    expect(parseFingerprint('{"sources":[],"hash":"abc123"}')).toBe("abc123");
  });

  it.each([
    ['{"sources":[]}', "hash"],
    ['{"hash":""}', "hash"],
    ["not json", "JSON"],
  ])("refuses %s", (output, reason) => {
    expect(() => parseFingerprint(output)).toThrow(reason);
  });
});

describe("build command lines", () => {
  it("prebuilds the iOS project from scratch", () => {
    expect(prebuildArgs()).toEqual(["exec", "expo", "prebuild", "--platform", "ios", "--clean"]);
  });

  it("builds Debug for any simulator, signed ad hoc, for the host architecture", () => {
    const args = xcodebuildArgs("development-client", "/derived", "arm64");

    expect(args).toContain("generic/platform=iOS Simulator");
    expect(args).toContain("ARCHS=arm64");
    expect(args).toContain("CODE_SIGN_IDENTITY=-");
    expect(args[args.indexOf("-configuration") + 1]).toBe("Debug");
    expect(args.at(-1)).toBe("build");
    expect(args[args.indexOf("-derivedDataPath") + 1]).toBe("/derived");
  });

  it("builds for x86_64 on an Intel Mac", () => {
    expect(xcodebuildArgs("development-client", "/derived", "x64")).toContain("ARCHS=x86_64");
  });

  // The shell is cached by native fingerprint, which JavaScript does not change. JavaScript built
  // into it would be old by the next run, and a run that failed to replace it would test that.
  it("builds the release shell in Release, with no JavaScript in it", () => {
    const args = xcodebuildArgs("release-shell", "/derived", "arm64");

    expect(args[args.indexOf("-configuration") + 1]).toBe("Release");
    expect(args).toContain("SKIP_BUNDLING=1");
    expect(xcodebuildArgs("development-client", "/derived", "arm64")).not.toContain(
      "SKIP_BUNDLING=1",
    );
  });

  it.each([
    ["development-client", "Debug"],
    ["release-shell", "Release"],
  ] as const)("finds the %s where %s builds for the simulator leave it", (nativeApp, folder) => {
    expect(builtAppPath(nativeApp, "/derived")).toBe(
      `/derived/Build/Products/${folder}-iphonesimulator/Andthen.app`,
    );
  });
});

describe("devClientLink", () => {
  it("points the development client at Metro on the recorded port", () => {
    expect(devClientLink(8083)).toBe(
      "andthen://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8083",
    );
  });
});

describe("createSimulatorArgs", () => {
  it("names the device and gives its type and runtime", () => {
    expect(createSimulatorArgs("andthen-x", "type.id", "runtime.id")).toEqual([
      "create",
      "andthen-x",
      "type.id",
      "runtime.id",
    ]);
  });
});
