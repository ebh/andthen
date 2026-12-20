import { afterEach, describe, expect, it } from "vitest";

import { baseRefForRun } from "./strykerBase.ts";
import { createTestRepo, type TestRepo } from "./testGitRepo.ts";

const repos: TestRepo[] = [];

afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.remove();
  }
});

function stackedRepo(parentHasPullRequest: boolean): TestRepo {
  const repo = createTestRepo();
  repos.push(repo);
  repo.git("update-ref", "refs/remotes/origin/main", repo.base);
  repo.git("checkout", "-q", "-b", "parent");
  repo.write("src/shared/p.ts", "export const p = 1;\n");
  repo.commit("parent work");
  repo.git("update-ref", "refs/remotes/origin/parent", "HEAD");
  repo.git("checkout", "-q", "-b", "child");
  const parent = parentHasPullRequest
    ? {
        branch: "parent",
        pullRequest: { number: 1, id: "PR_x", url: "https://github.com/o/r/pull/1" },
      }
    : { branch: "parent" };
  repo.write(
    ".git/gh-stack",
    JSON.stringify({
      stacks: [{ trunk: { branch: "main" }, branches: [parent, { branch: "child" }] }],
    }),
  );

  return repo;
}

describe("baseRefForRun", () => {
  it("is origin/main with no argument and no stack", () => {
    const repo = createTestRepo();
    repos.push(repo);

    expect(baseRefForRun([], repo.dir)).toBe("origin/main");
  });

  it("is the stack parent with no argument, the same branch the PR hook picks", () => {
    expect(baseRefForRun([], stackedRepo(true).dir)).toBe("origin/parent");
  });

  it("is origin/main when a branch below has no PR yet", () => {
    expect(baseRefForRun([], stackedRepo(false).dir)).toBe("origin/main");
  });

  it("takes --base as given", () => {
    expect(baseRefForRun(["--base", "origin/main"], stackedRepo(true).dir)).toBe("origin/main");
  });

  it.each([["--base"], ["--base", ""], ["--base", "-x"], ["--nope"], ["--base", "a", "b"]])(
    "rejects the arguments %j",
    (...args) => {
      expect(() => baseRefForRun(args, stackedRepo(true).dir)).toThrow("Usage");
    },
  );
});
