import { realpathSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  baseRefFor,
  gatherScopeInput,
  isTreeClean,
  isUnmergedBranch,
  mergeBase,
  parseNameStatus,
  topLevelOf,
} from "./branchChanges.ts";
import { strykerScope } from "./strykerScope.ts";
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

  it("reads a rename as the old and the new path", () => {
    expect(parseNameStatus("R100\0src/a.ts\0src/deep/a.ts\0M\0src/b.ts\0")).toEqual([
      { status: "R", from: "src/a.ts", path: "src/deep/a.ts" },
      { status: "M", path: "src/b.ts" },
    ]);
  });

  it("fails on a rename with no new path", () => {
    expect(() => parseNameStatus("R90\0src/a.ts\0")).toThrow("no new path");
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

function stackedRepo(): TestRepo {
  const repo = newRepo();
  repo.git("update-ref", "refs/remotes/origin/main", repo.base);
  repo.git("checkout", "-q", "-b", "parent");
  repo.write(
    "stryker.config.json",
    JSON.stringify({ mutate: ["src/shared/**/*.ts"], plugins: [] }),
  );
  repo.commit("parent changes the Stryker config");
  repo.git("update-ref", "refs/remotes/origin/parent", "HEAD");
  repo.git("checkout", "-q", "-b", "child");
  repo.write("src/shared/b.ts", "export const b = 1;\n");
  repo.commit("child adds b");

  return repo;
}

describe("a base other than origin/main", () => {
  it("scopes a stacked branch to its own changes, not its parent's", () => {
    const repo = stackedRepo();

    const againstParent = mergeBase(repo.dir, "origin/parent");
    const againstMain = mergeBase(repo.dir);

    expect(
      strykerScope(gatherScopeInput(repo.dir, againstParent, { committedOnly: true })),
    ).toEqual({
      kind: "files",
      files: ["src/shared/b.ts"],
    });
    expect(
      strykerScope(gatherScopeInput(repo.dir, againstMain, { committedOnly: true })).kind,
    ).toBe("full");
  });

  it("fails when the base is not an ancestor of HEAD", () => {
    const repo = stackedRepo();
    repo.git("checkout", "-q", "parent");
    repo.write("src/shared/c.ts", "export const c = 1;\n");
    repo.commit("parent moves on");
    repo.git("update-ref", "refs/remotes/origin/parent", "HEAD");
    repo.git("checkout", "-q", "child");

    expect(() => mergeBase(repo.dir, "origin/parent")).toThrow(
      "origin/parent is not an ancestor of HEAD",
    );
  });

  it("fails when the base does not exist", () => {
    const repo = stackedRepo();

    expect(() => mergeBase(repo.dir, "origin/nope")).toThrow("origin/nope does not exist");
  });

  it("does not need origin/main to be an ancestor, because main moves on", () => {
    const repo = stackedRepo();
    repo.git("checkout", "-q", "main");
    repo.write("docs/n.md", "n\n");
    repo.commit("main moves on");
    repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
    repo.git("checkout", "-q", "child");

    expect(mergeBase(repo.dir)).toBe(repo.base);
  });
});

describe("baseRefFor", () => {
  it("is origin/main for main, and prefers the remote ref of another branch", () => {
    const repo = newRepo();
    repo.git("branch", "parent");
    expect(baseRefFor(repo.dir, "main")).toBe("origin/main");
    expect(baseRefFor(repo.dir, "parent")).toBe("parent");

    repo.git("update-ref", "refs/remotes/origin/parent", "HEAD");
    expect(baseRefFor(repo.dir, "parent")).toBe("origin/parent");
  });

  it.each(["--output=x", "a..b", "a b", "a~1"])("rejects %j as a branch name", (name) => {
    expect(() => baseRefFor(newRepo().dir, name)).toThrow("is not a branch name");
  });

  it("fails for a branch that is nowhere", () => {
    expect(() => baseRefFor(newRepo().dir, "gone")).toThrow("does not exist");
  });

  it("takes the local ref when the remote one is stale after an amend and a rebase", () => {
    const repo = newRepo();
    repo.git("update-ref", "refs/remotes/origin/main", repo.base);
    repo.git("checkout", "-q", "-b", "parent");
    repo.write("src/shared/p.ts", "export const p = 1;\n");
    repo.commit("parent work");
    repo.git("update-ref", "refs/remotes/origin/parent", "HEAD");
    repo.write("src/shared/p.ts", "export const p = 2;\n");
    repo.git("add", "-A");
    repo.git("commit", "-q", "--amend", "-m", "parent work, amended");
    repo.git("checkout", "-q", "-b", "child");

    expect(baseRefFor(repo.dir, "parent")).toBe("parent");
  });

  it("fails when no ref of the branch is an ancestor of HEAD", () => {
    const repo = newRepo();
    repo.git("checkout", "-q", "-b", "parent");
    repo.write("src/shared/p.ts", "export const p = 1;\n");
    repo.commit("parent work");
    repo.git("update-ref", "refs/remotes/origin/parent", "HEAD");
    repo.git("checkout", "-q", "main");
    repo.write("src/shared/q.ts", "export const q = 1;\n");
    repo.commit("unrelated");

    expect(() => baseRefFor(repo.dir, "parent")).toThrow("is not an ancestor of HEAD");
  });
});

function repoWithBranch(): TestRepo {
  const repo = newRepo();
  repo.git("checkout", "-q", "-b", "work");
  repo.write("src/shared/w.ts", "export const w = 1;\n");
  repo.commit("work");
  repo.git("checkout", "-q", "main");
  repo.git("update-ref", "refs/remotes/origin/main", repo.base);

  return repo;
}

describe("isUnmergedBranch", () => {
  it("is true for a branch that origin/main does not contain", () => {
    expect(isUnmergedBranch(repoWithBranch().dir, "work")).toBe(true);
  });

  it("is false once origin/main contains the branch, and for a branch that is gone", () => {
    const repo = repoWithBranch();
    repo.git("update-ref", "refs/remotes/origin/main", "work");

    expect(isUnmergedBranch(repo.dir, "work")).toBe(false);
    expect(isUnmergedBranch(repo.dir, "gone")).toBe(false);
  });

  it("is true when the remote ref was merged but the local branch has new commits", () => {
    const repo = repoWithBranch();
    repo.git("update-ref", "refs/remotes/origin/work", "work");
    repo.git("update-ref", "refs/remotes/origin/main", "work");
    repo.git("checkout", "-q", "work");
    repo.write("src/shared/more.ts", "export const m = 1;\n");
    repo.commit("more work");

    expect(isUnmergedBranch(repo.dir, "work")).toBe(true);
  });
});

function moveTo(repo: TestRepo, newText: string): void {
  repo.git("mv", "src/shared/a.ts", "src/shared/deep.ts");
  repo.write("src/shared/deep.ts", newText);
  repo.commit("move a");
}

describe("moves in the scope input", () => {
  const original = [
    'import { z } from "zod";',
    'import { helper } from "./helper";',
    "",
    "export const a = helper(z.string());",
    "export const long = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => n * 2).filter((n) => n > 4);",
    "",
  ].join("\n");

  function repoWithFile(): { repo: TestRepo; base: string } {
    const repo = newRepo();
    repo.write("src/shared/a.ts", original);
    repo.write("src/shared/helper.ts", "export const helper = (x: unknown) => x;\n");
    repo.commit("add a");

    return { repo, base: repo.git("rev-parse", "HEAD").trim() };
  }

  it("reads a move as a rename, and a move that rewrites import names as unchanged code", () => {
    const { repo, base } = repoWithFile();
    moveTo(repo, original.replace('"./helper"', '"../shared/helper"'));

    const input = gatherScopeInput(repo.dir, base, { committedOnly: true });
    const [change] = input.changes;

    expect(input.changes).toEqual([
      { status: "R", from: "src/shared/a.ts", path: "src/shared/deep.ts" },
    ]);
    expect(change !== undefined && input.changesOnlyImportSpecifiers(change)).toBe(true);
    expect(strykerScope(input)).toEqual({ kind: "skip" });
  });

  it("mutates a moved file that also has another edit", () => {
    const { repo, base } = repoWithFile();
    moveTo(repo, original.replace('"./helper"', '"../shared/helper"').replace("n > 4", "n > 5"));

    const input = gatherScopeInput(repo.dir, base, { committedOnly: true });

    expect(strykerScope(input)).toEqual({ kind: "files", files: ["src/shared/deep.ts"] });
  });

  it("skips an edit in place that only rewrites an import name", () => {
    const { repo, base } = repoWithFile();
    repo.write("src/shared/a.ts", original.replace('"./helper"', '"./helper.ts"'));
    repo.commit("add extension");

    expect(strykerScope(gatherScopeInput(repo.dir, base, { committedOnly: true }))).toEqual({
      kind: "skip",
    });
  });

  it("mutates an edit in place that points an import at a different file", () => {
    const { repo, base } = repoWithFile();
    repo.write("src/shared/other.ts", "export const helper = (x: unknown) => [x];\n");
    repo.write("src/shared/a.ts", original.replace('"./helper"', '"./other"'));
    repo.commit("swap the helper");

    expect(strykerScope(gatherScopeInput(repo.dir, base, { committedOnly: true }))).toEqual({
      kind: "files",
      files: ["src/shared/a.ts", "src/shared/other.ts"],
    });
  });

  it("skips a file whose import follows a target the same change moved", () => {
    const { repo, base } = repoWithFile();
    repo.git("mv", "src/shared/helper.ts", "src/shared/deep.ts");
    repo.write("src/shared/a.ts", original.replace('"./helper"', '"./deep"'));
    repo.commit("move the helper");

    expect(strykerScope(gatherScopeInput(repo.dir, base, { committedOnly: true }))).toEqual({
      kind: "skip",
    });
  });

  it("compares the working tree when not committedOnly", () => {
    const { repo, base } = repoWithFile();
    repo.git("mv", "src/shared/a.ts", "src/shared/deep.ts");
    repo.write("src/shared/deep.ts", original.replace("n > 4", "n > 5"));

    expect(strykerScope(gatherScopeInput(repo.dir, base, { committedOnly: false }))).toEqual({
      kind: "files",
      files: ["src/shared/deep.ts"],
    });
  });
});
