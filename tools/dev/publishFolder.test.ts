import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { publishFolder } from "./publishFolder.ts";

let dir: string;
let staging: string;
let final: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "publish-"));
  staging = join(dir, "staging");
  final = join(dir, "shared", "final");
  mkdirSync(staging);
  writeFileSync(join(staging, "file"), "mine");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const complete = (): boolean => existsSync(join(final, "file"));

describe("publishFolder", () => {
  it("moves the staging folder into place, making the folder above it", () => {
    expect(publishFolder(staging, final, complete)).toBe("published");

    expect(readFileSync(join(final, "file"), "utf8")).toBe("mine");
    expect(existsSync(staging)).toBe(false);
  });

  it("keeps a complete folder another run published and deletes its own copy", () => {
    mkdirSync(final, { recursive: true });
    writeFileSync(join(final, "file"), "theirs");

    expect(publishFolder(staging, final, complete)).toBe("kept");

    expect(readFileSync(join(final, "file"), "utf8")).toBe("theirs");
    expect(existsSync(staging)).toBe(false);
  });

  it("replaces a folder that is not complete", () => {
    mkdirSync(final, { recursive: true });
    writeFileSync(join(final, "leftover"), "half");

    expect(publishFolder(staging, final, complete)).toBe("published");

    expect(existsSync(join(final, "leftover"))).toBe(false);
    expect(readFileSync(join(final, "file"), "utf8")).toBe("mine");
  });
});
