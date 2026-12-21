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
    [[], { ipad: false, keep: false }],
    [["--ipad"], { ipad: true, keep: false }],
    [["--keep"], { ipad: false, keep: true }],
    [["--keep", "--ipad"], { ipad: true, keep: true }],
  ])("reads %j", (args, options) => {
    expect(parseDevIosArgs(args)).toEqual(options);
  });

  it("refuses an argument it does not know, with the usage", () => {
    expect(() => parseDevIosArgs(["--ipad", "--tablet"])).toThrow(
      "Unknown argument --tablet. Usage: pnpm dev:ios [--ipad] [--keep]",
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
    const args = xcodebuildArgs("/derived", "arm64");

    expect(args).toContain("generic/platform=iOS Simulator");
    expect(args).toContain("ARCHS=arm64");
    expect(args).toContain("CODE_SIGN_IDENTITY=-");
    expect(args.at(-1)).toBe("build");
    expect(args[args.indexOf("-derivedDataPath") + 1]).toBe("/derived");
  });

  it("builds for x86_64 on an Intel Mac", () => {
    expect(xcodebuildArgs("/derived", "x64")).toContain("ARCHS=x86_64");
  });

  it("finds the app where Debug builds for the simulator leave it", () => {
    expect(builtAppPath("/derived")).toBe(
      "/derived/Build/Products/Debug-iphonesimulator/Andthen.app",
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
