import { realpathSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  gatherScopeInput,
  isTreeClean,
  mergeBase,
  parseNameStatus,
  topLevelOf,
} from "./branchChanges.ts";
import { createTestRepo, type TestRepo } from "./testGitRepo.ts";

const repos: TestRepo[] = [];

afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.remove();
  }
});

function newRepo(): TestRepo {
  const repo = createTestRepo();
  repos.push(repo);
  return repo;
}

describe("parseNameStatus", () => {
  it("reads status and path pairs", () => {
    expect(parseNameStatus("M\0src/a.ts\0A\0src/b.ts\0D\0src/c.ts\0")).toEqual([
      { status: "M", path: "src/a.ts" },
      { status: "A", path: "src/b.ts" },
      { status: "D", path: "src/c.ts" },
    ]);
  });

  it("counts a type change as a modification", () => {
    expect(parseNameStatus("T\0src/a.ts\0")).toEqual([{ status: "M", path: "src/a.ts" }]);
  });

  it("is empty for empty output", () => {
    expect(parseNameStatus("")).toEqual([]);
  });

  it("fails on a status it does not know", () => {
    expect(() => parseNameStatus("U\0src/a.ts\0")).toThrow("Unexpected git status U");
  });

  it("fails on a status with no path", () => {
    expect(() => parseNameStatus("M\0")).toThrow("no path");
  });
});

function repoWithCommittedAndStrayChanges(): TestRepo {
  const repo = newRepo();
  repo.write("src/shared/b.ts", "export const b = 1;\n");
  repo.git("rm", "-q", "src/shared/a.ts");
  repo.commit("branch work");
  repo.write("src/shared/c.ts", "export const c = 1;\n");
  repo.write("package.json", JSON.stringify({ dependencies: { zod: "9.9.9" } }));

  return repo;
}

describe("gatherScopeInput", () => {
  it("sees only the committed changes with committedOnly", () => {
    const repo = repoWithCommittedAndStrayChanges();

    const input = gatherScopeInput(repo.dir, repo.base, { committedOnly: true });

    expect(input.changes).toEqual([
      { status: "D", path: "src/shared/a.ts" },
      { status: "A", path: "src/shared/b.ts" },
    ]);
    expect(input.currentDependencies).toEqual({ zod: "4.0.0" });
    expect(input.exists("src/shared/b.ts")).toBe(true);
    expect(input.exists("src/shared/c.ts")).toBe(false);
    expect(input.exists("src/shared/a.ts")).toBe(false);
  });

  it("ignores an uncommitted revert of a committed change with committedOnly", () => {
    const repo = newRepo();
    repo.write("src/shared/a.ts", "export const a = 2;\n");
    repo.commit("edit");
    repo.git("checkout", repo.base, "--", "src/shared/a.ts");

    const input = gatherScopeInput(repo.dir, repo.base, { committedOnly: true });

    expect(input.changes).toEqual([{ status: "M", path: "src/shared/a.ts" }]);
  });

  it("also sees untracked files and uncommitted edits without committedOnly", () => {
    const repo = repoWithCommittedAndStrayChanges();

    const input = gatherScopeInput(repo.dir, repo.base, { committedOnly: false });

    expect(input.changes).toEqual([
      { status: "M", path: "package.json" },
      { status: "D", path: "src/shared/a.ts" },
      { status: "A", path: "src/shared/b.ts" },
      { status: "A", path: "src/shared/c.ts" },
    ]);
    expect(input.currentDependencies).toEqual({ zod: "9.9.9" });
    expect(input.exists("src/shared/c.ts")).toBe(true);
  });

  it("reads the mutate list, the plugins and the base dependencies", () => {
    const repo = newRepo();

    const input = gatherScopeInput(repo.dir, repo.base, { committedOnly: true });

    expect(input.mutate).toEqual(["src/shared/**/*.ts"]);
    expect(input.plugins).toEqual(["./scripts/plugin.ts"]);
    expect(input.baseDependencies).toEqual({ zod: "4.0.0" });
  });
});

describe("isTreeClean", () => {
  it("is true for a committed tree, and false after an edit or a new file", () => {
    const repo = newRepo();
    expect(isTreeClean(repo.dir)).toBe(true);

    repo.write("src/shared/new.ts", "export {};\n");
    expect(isTreeClean(repo.dir)).toBe(false);

    repo.commit("add");
    expect(isTreeClean(repo.dir)).toBe(true);

    repo.write("src/shared/a.ts", "export const a = 2;\n");
    expect(isTreeClean(repo.dir)).toBe(false);
  });
});

describe("mergeBase", () => {
  it("explains how to fetch when origin/main is missing", () => {
    const repo = newRepo();

    expect(() => mergeBase(repo.dir)).toThrow("origin/main does not exist");
  });

  it("finds the commit the branch left origin/main at", () => {
    const repo = newRepo();
    repo.git("update-ref", "refs/remotes/origin/main", repo.base);
    repo.write("src/shared/b.ts", "export const b = 1;\n");
    repo.commit("branch work");

    expect(mergeBase(repo.dir)).toBe(repo.base);
  });
});

describe("topLevelOf", () => {
  it("finds the repo root from a subfolder", () => {
    const repo = newRepo();
    repo.write("src/shared/deep/x.ts", "export {};\n");

    expect(topLevelOf(join(repo.dir, "src/shared/deep"))).toBe(realpathSync(repo.dir));
  });
});
