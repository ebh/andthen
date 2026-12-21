import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  parseSimulatorRegistry,
  readSimulatorRegistry,
  serialiseSimulatorRegistry,
  simulatorRegistryPath,
  withoutSimulators,
  withSimulator,
  writeSimulatorRegistry,
} from "./simulatorRegistry.ts";

const A = { udid: "AAAA", worktree: "/repo/.claude/worktrees/a" };
const B = { udid: "BBBB", worktree: "/repo/.claude/worktrees/b" };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "registry-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("simulator registry", () => {
  it("lives in the user's cache folder", () => {
    expect(simulatorRegistryPath("/home/me")).toBe(
      "/home/me/Library/Caches/andthen/simulators.json",
    );
  });

  // Pins the file format that the tool making simulators and dev:clean agree on. Without it
  // a writer could add fields that dev:clean silently ignores, or drop one it needs.
  it("round-trips through its text form and refuses other shapes", () => {
    const registry = { simulators: [A, B] };

    expect(parseSimulatorRegistry(serialiseSimulatorRegistry(registry))).toEqual(registry);
    expect(() => parseSimulatorRegistry('{"simulators":[{"udid":"X"}]}')).toThrow("worktree");
    expect(() => parseSimulatorRegistry('{"simulators":[],"extra":1}')).toThrow("extra");
    expect(() => parseSimulatorRegistry("not json")).toThrow("Unexpected token");
  });

  it("adds a simulator, replacing one with the same device ID", () => {
    const moved = { udid: "AAAA", worktree: "/repo/.claude/worktrees/c" };

    expect(withSimulator({ simulators: [A, B] }, moved)).toEqual({ simulators: [B, moved] });
  });

  it("removes the simulators it is given", () => {
    expect(withoutSimulators({ simulators: [A, B] }, ["AAAA"])).toEqual({ simulators: [B] });
  });

  it("reads null when the file is absent, and what was written when it exists", () => {
    const path = join(dir, "nested", "simulators.json");

    expect(readSimulatorRegistry(path)).toBeNull();

    writeSimulatorRegistry(path, { simulators: [A] });

    expect(readSimulatorRegistry(path)).toEqual({ simulators: [A] });
  });

  it("replaces the file in one step and leaves no temporary file beside it", () => {
    const path = join(dir, "again.json");
    writeSimulatorRegistry(path, { simulators: [A] });
    writeSimulatorRegistry(path, { simulators: [B] });

    expect(readSimulatorRegistry(path)).toEqual({ simulators: [B] });
    expect(readdirSync(dir).filter((name) => name.startsWith("again"))).toEqual(["again.json"]);
  });

  // Pins that a damaged file is an error, not "no simulators": dev:clean must not carry on
  // as if there were nothing to clean, nor overwrite a file it could not read.
  it("throws on a file that is not a registry", () => {
    const path = join(dir, "bad.json");
    writeFileSync(path, "{}");

    expect(() => readSimulatorRegistry(path)).toThrow("simulators");
  });
});
