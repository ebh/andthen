import { describe, expect, it } from "vitest";

import {
  chooseNewSimulator,
  compareVersions,
  decideSimulator,
  familyOfDeviceType,
  parseDevices,
  registerSimulator,
  simulatorName,
  type SimDevice,
} from "./simulatorPlan.ts";

const type = (name: string, productFamily: string) => ({
  identifier: `id.${name.replaceAll(" ", "-")}`,
  name,
  productFamily,
});

const runtime = (
  version: string,
  names: [string, string][],
  overrides: { isAvailable?: boolean; platform?: string } = {},
) => ({
  identifier: `runtime.${version}`,
  version,
  platform: overrides.platform ?? "iOS",
  isAvailable: overrides.isAvailable ?? true,
  supportedDeviceTypes: names.map(([name, family]) => type(name, family)),
});

const MODELS: [string, string][] = [
  ["iPhone 11", "iPhone"],
  ["iPhone 17", "iPhone"],
  ["iPhone 17 Pro", "iPhone"],
  ["iPhone 16", "iPhone"],
  ["iPhone Air", "iPhone"],
  ["iPad mini (A17 Pro)", "iPad"],
  ["iPad Pro 11-inch (M5)", "iPad"],
  ["iPad Pro 11-inch (M4)", "iPad"],
  ["iPad Pro 13-inch (M5)", "iPad"],
  ["iPad Air 11-inch (M4)", "iPad"],
];

describe("familyOfDeviceType", () => {
  it.each([
    ["com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro", "iPhone"],
    ["com.apple.CoreSimulator.SimDeviceType.iPad-Pro-11-inch-M5", "iPad"],
    ["com.apple.CoreSimulator.SimDeviceType.Apple-Watch-Series-10", null],
    [undefined, null],
  ])("reads %s as %s", (identifier, family) => {
    expect(familyOfDeviceType(identifier)).toBe(family);
  });
});

describe("parseDevices", () => {
  it("lists the available devices of every runtime with their family", () => {
    const devices = parseDevices({
      devices: {
        "runtime.a": [
          {
            udid: "A",
            name: "one",
            state: "Booted",
            isAvailable: true,
            deviceTypeIdentifier: "x.SimDeviceType.iPad-Air",
          },
          { udid: "B", name: "gone", state: "Shutdown", isAvailable: false },
        ],
        "runtime.b": [{ udid: "C", name: "two", state: "Shutdown", isAvailable: true }],
      },
    });

    expect(devices).toEqual([
      { udid: "A", name: "one", state: "Booted", family: "iPad" },
      { udid: "C", name: "two", state: "Shutdown", family: null },
    ]);
  });
});

describe("compareVersions", () => {
  it.each([
    ["26.10", "26.5", 1],
    ["26.3.1", "26.3", 1],
    ["26.3", "26.3.0", 0],
    ["25.9", "26.0", -1],
    ["x", "0", 0],
  ])("compares %s with %s", (a, b, sign) => {
    expect(Math.sign(compareVersions(a, b))).toBe(sign);
  });
});

describe("chooseNewSimulator", () => {
  const json = {
    runtimes: [
      runtime("26.3.1", MODELS),
      runtime("26.5", MODELS),
      runtime("27.0", MODELS, { isAvailable: false }),
      runtime("11.0", MODELS, { platform: "watchOS" }),
    ],
  };

  it("takes the newest available iOS runtime and the plain newest iPhone", () => {
    expect(chooseNewSimulator(json, "iPhone", "andthen-x")).toEqual({
      name: "andthen-x",
      deviceType: "id.iPhone-17",
      runtime: "runtime.26.5",
    });
  });

  it("takes an 11-inch iPad Pro for an iPad", () => {
    expect(chooseNewSimulator(json, "iPad", "andthen-x").deviceType).toBe(
      "id.iPad-Pro-11-inch-(M5)",
    );
  });

  it("falls back to the newest device type of the family when no plain model exists", () => {
    const only = {
      runtimes: [
        runtime("26.5", [
          ["iPhone Air", "iPhone"],
          ["iPhone 17 Pro", "iPhone"],
        ]),
      ],
    };

    expect(chooseNewSimulator(only, "iPhone", "n").deviceType).toBe("id.iPhone-17-Pro");
  });

  it("skips a runtime that supports no device of the family", () => {
    const mixed = {
      runtimes: [runtime("26.5", [["iPhone 17", "iPhone"]]), runtime("26.3", MODELS)],
    };

    expect(chooseNewSimulator(mixed, "iPad", "n").runtime).toBe("runtime.26.3");
  });

  it("says so when no runtime fits", () => {
    expect(() => chooseNewSimulator({ runtimes: [] }, "iPhone", "n")).toThrow(
      "No available iOS runtime",
    );
  });
});

describe("decideSimulator", () => {
  const worktree = "/repo/.claude/worktrees/a";
  const phone: SimDevice = { udid: "P", name: "p", state: "Shutdown", family: "iPhone" };
  const pad: SimDevice = { udid: "T", name: "t", state: "Shutdown", family: "iPad" };
  const registry = { simulators: [{ udid: "P", worktree }] };

  it("reuses the registered simulator of the family asked for", () => {
    expect(decideSimulator(registry, worktree, [phone], "iPhone")).toEqual({
      action: "reuse",
      udid: "P",
    });
  });

  it("creates one when the worktree has none", () => {
    expect(decideSimulator({ simulators: [] }, worktree, [phone], "iPhone")).toEqual({
      action: "create",
      delete: [],
    });
  });

  it("does not take another worktree's simulator", () => {
    const other = { simulators: [{ udid: "P", worktree: "/repo/.claude/worktrees/b" }] };

    expect(decideSimulator(other, worktree, [phone], "iPhone")).toEqual({
      action: "create",
      delete: [],
    });
  });

  it("replaces a simulator of the other family, deleting the old one", () => {
    expect(decideSimulator(registry, worktree, [phone], "iPad")).toEqual({
      action: "create",
      delete: ["P"],
    });
  });

  it("creates a new one, deleting nothing, when the registered one is gone", () => {
    expect(decideSimulator(registry, worktree, [pad], "iPhone")).toEqual({
      action: "create",
      delete: [],
    });
  });
});

describe("registerSimulator", () => {
  it("replaces the worktree's earlier entries and keeps the others", () => {
    const registry = {
      simulators: [
        { udid: "OLD", worktree: "/w/a" },
        { udid: "KEEP", worktree: "/w/b" },
      ],
    };

    expect(registerSimulator(registry, "/w/a", "NEW")).toEqual({
      simulators: [
        { udid: "KEEP", worktree: "/w/b" },
        { udid: "NEW", worktree: "/w/a" },
      ],
    });
  });
});

describe("registerSimulator after another worktree registered meanwhile", () => {
  it("keeps the entry the other worktree added when it is applied to the registry read last", () => {
    const readFirst = { simulators: [{ udid: "A", worktree: "/w/a" }] };
    const readLast = { simulators: [...readFirst.simulators, { udid: "B", worktree: "/w/b" }] };

    expect(registerSimulator(readLast, "/w/c", "C").simulators.map(({ udid }) => udid)).toEqual([
      "A",
      "B",
      "C",
    ]);
  });
});

describe("simulatorName", () => {
  it.each([
    ["/repo/.claude/worktrees/dev-ios", "andthen-dev-ios"],
    ["/repo/.claude/worktrees/dev-ios/", "andthen-dev-ios"],
    ["/", "andthen-worktree"],
  ])("names the simulator of %s", (worktree, name) => {
    expect(simulatorName(worktree)).toBe(name);
  });
});
