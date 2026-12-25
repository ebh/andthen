import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { switchesOffEffectBan } from "./effectBan.ts";
import { clearGitEnvironment } from "./testGitRepo.ts";

const topLevel = join(dirname(fileURLToPath(import.meta.url)), "../..");

describe("the effect ban", () => {
  // Pins that the ban has no way round it in the app: a disable comment would let an effect back in
  // with nobody asked. `.claude/rules/effects.md` says what to write instead.
  it("is not switched off by a comment in any source file", () => {
    clearGitEnvironment();
    const files = execFileSync("git", ["ls-files", "-z", "src", "testkit"], {
      cwd: topLevel,
      encoding: "utf8",
    })
      .split("\0")
      .filter((file) => /\.tsx?$/.test(file));
    const offenders = files.filter((file) =>
      switchesOffEffectBan(readFileSync(join(topLevel, file), "utf8")),
    );

    expect(files.length).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });
});
