import { describe, expect, it } from "vitest";

import { API_LEVEL } from "../../src/shared/apiLevel.ts";
import { DEFAULT_DEV_PORTS } from "./devPorts.ts";
import {
  apiOrigin,
  isTestRun,
  maestroArguments,
  passedOnVariables,
  resolveApiOrigin,
  seedVariables,
} from "./maestroCommand.ts";

const origin = (): string => "https://example.com";
const noOrigin = (): string => {
  throw new Error("not needed");
};

describe("apiOrigin", () => {
  it.each([
    ["https://andthen-preview.example.workers.dev", "https://andthen-preview.example.workers.dev"],
    ["https://andthen-preview.example.workers.dev/", "https://andthen-preview.example.workers.dev"],
    ["https://example.com:8443/api/stories", "https://example.com:8443"],
    ["HTTPS://Example.COM:443", "https://example.com"],
    ["http://localhost:8787", "http://localhost:8787"],
    ["http://127.0.0.1:8787/api", "http://127.0.0.1:8787"],
  ])("turns %s into the origin %s", (raw, expected) => {
    expect(apiOrigin(raw)).toBe(expected);
  });

  it.each([
    [undefined, "Set API_ORIGIN"],
    ["", "Set API_ORIGIN"],
    ["not a url", "not a URL"],
    ["example.com", "not a URL"],
    ["ftp://example.com", "https origin"],
    ["file:///tmp/x", "https origin"],
    ["http://example.com", "https origin"],
    ["ftp://localhost:8787", "https origin"],
    ["http://localhost.example.com:8787", "https origin"],
  ])("rejects %s", (raw, message) => {
    expect(() => apiOrigin(raw)).toThrow(message);
  });
});

describe("maestroArguments", () => {
  it("runs every flow with no arguments", () => {
    expect(maestroArguments([], "/out", "/flows", origin)).toEqual([
      "test",
      "--test-output-dir",
      "/out",
      "-e",
      "API_ORIGIN=https://example.com",
      "-e",
      `API_LEVEL=${API_LEVEL.toString()}`,
      "/flows",
    ]);
  });

  it("gives one flow the same output folder and values", () => {
    expect(maestroArguments(["test", "e2e/store-app/03.yaml"], "/out", "/flows", origin)).toEqual([
      "test",
      "--test-output-dir",
      "/out",
      "-e",
      "API_ORIGIN=https://example.com",
      "-e",
      `API_LEVEL=${API_LEVEL.toString()}`,
      "e2e/store-app/03.yaml",
    ]);
  });

  it("keeps an output folder the caller chose", () => {
    const result = maestroArguments(
      ["test", "--test-output-dir", "/mine", "flow.yaml"],
      "/out",
      "/flows",
      origin,
    );

    expect(result.filter((argument) => argument === "--test-output-dir")).toHaveLength(1);
    expect(result).toContain("/mine");
  });

  it("keeps Maestro's global options before test and adds the values after it", () => {
    expect(
      maestroArguments(["--udid", "ABC", "test", "e2e/store-app/"], "/out", "/flows", origin),
    ).toEqual([
      "--udid",
      "ABC",
      "test",
      "--test-output-dir",
      "/out",
      "-e",
      "API_ORIGIN=https://example.com",
      "-e",
      `API_LEVEL=${API_LEVEL.toString()}`,
      "e2e/store-app/",
    ]);
  });

  it("recognises the --test-output-dir=<folder> form", () => {
    const result = maestroArguments(
      ["test", "--test-output-dir=/mine", "f.yaml"],
      "/out",
      "/flows",
      origin,
    );

    expect(result).toContain("--test-output-dir=/mine");
    expect(result).not.toContain("/out");
  });

  it("passes other commands through without needing an origin", () => {
    expect(maestroArguments(["--version"], "/out", "/flows", noOrigin)).toEqual(["--version"]);
  });
});

describe("maestroArguments with a simulator and extra values", () => {
  it("runs on the simulator and passes the values after the built-in ones", () => {
    expect(
      maestroArguments(["test", "f.yaml"], "/out", "/flows", origin, {
        device: "SIM-1",
        variables: { SEED_STORY_ID: "abc12" },
      }),
    ).toEqual([
      "--device",
      "SIM-1",
      "test",
      "--test-output-dir",
      "/out",
      "-e",
      "API_ORIGIN=https://example.com",
      "-e",
      `API_LEVEL=${API_LEVEL.toString()}`,
      "-e",
      "SEED_STORY_ID=abc12",
      "f.yaml",
    ]);
  });

  it.each([
    [["--udid", "OTHER", "test", "f.yaml"]],
    [["--device=OTHER", "test", "f.yaml"]],
    [["--device", "OTHER", "test", "f.yaml"]],
  ])("leaves a simulator the caller chose alone: %j", (args) => {
    const result = maestroArguments(args, "/out", "/flows", origin, { device: "SIM-1" });

    expect(result).not.toContain("SIM-1");
    expect(result.join(" ")).toContain("OTHER");
  });

  it("does not add a simulator to a command that is not a test run", () => {
    expect(
      maestroArguments(["hierarchy"], "/out", "/flows", noOrigin, { device: "SIM-1" }),
    ).toEqual(["hierarchy"]);
  });
});

describe("resolveApiOrigin", () => {
  it("prefers API_ORIGIN", () => {
    expect(resolveApiOrigin("https://example.com/x", DEFAULT_DEV_PORTS)).toBe(
      "https://example.com",
    );
  });

  it.each([undefined, ""])("falls back to the Worker of pnpm dev when API_ORIGIN is %j", (raw) => {
    expect(resolveApiOrigin(raw, { ...DEFAULT_DEV_PORTS, worker: 8790 })).toBe(
      "http://localhost:8790",
    );
  });

  it("asks for API_ORIGIN or pnpm dev when it has neither", () => {
    expect(() => resolveApiOrigin(undefined, null)).toThrow("start `pnpm dev`");
  });
});

describe("isTestRun", () => {
  it.each([
    [[], true],
    [["test", "f.yaml"], true],
    [["--udid", "A", "test"], true],
    [["hierarchy"], false],
  ])("reads %j as %s", (args, expected) => {
    expect(isTestRun(args)).toBe(expected);
  });
});

describe("seedVariables", () => {
  it("names each story, its device token and the other writer", () => {
    expect(
      seedVariables({
        holder: {
          storyId: "abc12",
          deviceToken: "tok",
          names: { me: "Dev me x", other: "Dev other x" },
        },
        long: {
          storyId: "def34",
          deviceToken: "long-tok",
          names: { me: "Dev me y", other: "Dev other y" },
        },
      }),
    ).toEqual({
      SEED_STORY_ID: "abc12",
      SEED_DEVICE_TOKEN: "tok",
      SEED_OTHER_NAME: "Dev other x",
      SEED_LONG_STORY_ID: "def34",
      SEED_LONG_DEVICE_TOKEN: "long-tok",
      SEED_LONG_OTHER_NAME: "Dev other y",
    });
  });
});

describe("passedOnVariables", () => {
  it("hands on the sign-in address", () => {
    expect(passedOnVariables({ SIGN_IN_EMAIL: "a+clerk_test@example.com", PATH: "/bin" })).toEqual({
      SIGN_IN_EMAIL: "a+clerk_test@example.com",
    });
  });

  it.each([{}, { SIGN_IN_EMAIL: "" }, { SIGN_IN_EMAIL: undefined }])(
    "hands on nothing for %j",
    (env) => {
      expect(passedOnVariables(env)).toEqual({});
    },
  );
});
