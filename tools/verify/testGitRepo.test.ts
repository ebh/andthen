import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { currentBranch } from "./branchChanges.ts";
import { createTestRepo, type TestRepo } from "./testGitRepo.ts";

const repos: TestRepo[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const repo of repos.splice(0)) {
    repo.remove();
  }
});

function newRepo(): TestRepo {
  const repo = createTestRepo();
  repos.push(repo);
  return repo;
}

describe("createTestRepo under an exported GIT_DIR", () => {
  // Pins that a test repo, and the code tested on it, stay off the repo git's variables name.
  // Without it, running the tests under `git rebase --exec` commits to the real repo. The repo
  // named here is a decoy, so a regression harms nothing.
  it("leaves the named repo alone, and points the code under test at the new one", () => {
    const decoy = newRepo();
    decoy.git("checkout", "-q", "-b", "decoy");
    decoy.write("decoy.txt", "decoy\n");
    decoy.commit("decoy work");
    const decoyTip = decoy.git("rev-parse", "HEAD");
    const gitDir = join(decoy.dir, ".git");
    vi.stubEnv("GIT_DIR", gitDir);

    const repo = newRepo();
    const branch = currentBranch(repo.dir);
    const decoyHead = execFileSync("git", ["--git-dir", gitDir, "rev-parse", "HEAD"], {
      encoding: "utf8",
    });

    expect(branch).toBe("main");
    expect(decoyHead).toBe(decoyTip);
  });
});
