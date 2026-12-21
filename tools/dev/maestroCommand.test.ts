import { describe, expect, it } from "vitest";

import { API_LEVEL } from "../../src/shared/apiLevel.ts";
import { apiOrigin, maestroArguments } from "./maestroCommand.ts";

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
