import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  PASS_RECORD_PATH,
  baseName,
  firstWord,
  patchId,
  readPassRecord,
  whyNoRecord,
  writePassRecord,
} from "./mutationPassRecord.ts";
import { createTestRepo, type TestRepo } from "./testGitRepo.ts";

const dirs: string[] = [];
const repos: TestRepo[] = [];

afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.remove();
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function emptyRepoDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "pass-record-"));
  dirs.push(dir);
  return dir;
}

describe("the pass record", () => {
  it("is undefined before anything is written", () => {
    expect(readPassRecord(emptyRepoDir())).toBeUndefined();
  });

  it("reads back the base and id it wrote, creating the reports folder", () => {
    const dir = emptyRepoDir();

    writePassRecord(dir, { base: "origin/main", patchId: "abc123" });

    expect(readPassRecord(dir)).toEqual({ base: "origin/main", patchId: "abc123" });
  });

  it("replaces an earlier record", () => {
    const dir = emptyRepoDir();

    writePassRecord(dir, { base: "origin/main", patchId: "first" });
    writePassRecord(dir, { base: "origin/parent", patchId: "second" });

    expect(readPassRecord(dir)).toEqual({ base: "origin/parent", patchId: "second" });
  });

  it("ignores a record in the old format, which names no base", () => {
    const dir = emptyRepoDir();
    mkdirSync(join(dir, "reports"));
    writeFileSync(join(dir, PASS_RECORD_PATH), "abc123\n");

    expect(readPassRecord(dir)).toBeUndefined();
  });
});

describe("firstWord", () => {
  it("takes the patch-id from git's output", () => {
    expect(firstWord("9f2c1d 4e5a6b\n")).toBe("9f2c1d");
  });

  it("is empty for empty output", () => {
    expect(firstWord("")).toBe("");
  });
});

function newRepo(): TestRepo {
  const repo = createTestRepo();
  repos.push(repo);
  return repo;
}

describe("patchId", () => {
  it("is empty when the branch changes nothing", () => {
    const repo = newRepo();

    expect(patchId(repo.dir, repo.base)).toBe("");
  });

  it("is the same for the same diff and differs after another commit", () => {
    const repo = newRepo();
    repo.write("src/shared/b.ts", "export const b = 1;\n");
    repo.commit("first");
    const first = patchId(repo.dir, repo.base);

    expect(first).toMatch(/^[0-9a-f]{40}$/);
    expect(patchId(repo.dir, repo.base)).toBe(first);

    repo.write("src/shared/c.ts", "export const c = 1;\n");
    repo.commit("second");

    expect(patchId(repo.dir, repo.base)).not.toBe(first);
  });

  it("ignores uncommitted changes", () => {
    const repo = newRepo();
    repo.write("src/shared/b.ts", "export const b = 1;\n");
    repo.commit("first");
    const first = patchId(repo.dir, repo.base);

    repo.write("src/shared/b.ts", "export const b = 2;\n");

    expect(patchId(repo.dir, repo.base)).toBe(first);
  });
});

describe("patchId and whitespace", () => {
  it("differs when only whitespace inside a string literal changes", () => {
    const repo = newRepo();
    repo.write("src/shared/b.ts", 'export const s = "a b";\n');
    repo.commit("first");
    const spaced = patchId(repo.dir, repo.base);

    repo.write("src/shared/b.ts", 'export const s = "ab";\n');
    repo.git("add", "-A");
    repo.git("commit", "--amend", "-m", "first");

    expect(patchId(repo.dir, repo.base)).not.toBe(spaced);
  });

  it("is the same for an unchanged diff after the commit is recreated", () => {
    const repo = newRepo();
    repo.write("src/shared/b.ts", 'export const s = "a b";\n');
    repo.commit("first");
    const first = patchId(repo.dir, repo.base);

    repo.git("commit", "--amend", "-m", "reworded");

    expect(patchId(repo.dir, repo.base)).toBe(first);
  });
});

describe("whyNoRecord", () => {
  const settled = { startedClean: true, cleanNow: true, startId: "a", idNow: "a" };

  it("allows a record when the tree stayed clean and the branch did not change", () => {
    expect(whyNoRecord(settled)).toBeUndefined();
  });

  it("refuses when the tree was dirty at the start", () => {
    expect(whyNoRecord({ ...settled, startedClean: false })).toContain("when the run started");
  });

  it("refuses when the tree is dirty now", () => {
    expect(whyNoRecord({ ...settled, cleanNow: false })).toContain("the working tree has");
  });

  it("refuses when the branch's commits changed during the run", () => {
    expect(whyNoRecord({ ...settled, idNow: "b" })).toContain("commits changed during the run");
  });
});

describe("baseName", () => {
  it("drops the origin prefix, so a local and a remote ref of a branch are one base", () => {
    expect(baseName("origin/parent")).toBe("parent");
    expect(baseName("parent")).toBe("parent");
    expect(baseName("origin/feature/x")).toBe("feature/x");
  });
});
