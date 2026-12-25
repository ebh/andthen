import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { writePassRecord, patchId } from "./mutationPassRecord.ts";
import type { Scope } from "./strykerScope.ts";
import { createTestRepo, type TestRepo } from "./testGitRepo.ts";
import {
  decide,
  evaluateStdin,
  findPrRaise,
  hookOutput,
  parseHookInput,
  targetBranchOf,
  type DecideInput,
  type Verdict,
} from "./mutationPassHook.ts";

describe("findPrRaise", () => {
  it.each([
    ["gh pr create --draft", ["gh", "pr", "create"]],
    ["cd x && gh pr create --draft", ["gh", "pr", "create"]],
    ["cd x; gh pr create", ["gh", "pr", "create"]],
    ["FOO=1 gh pr create", ["gh", "pr", "create"]],
    ["gh stack submit --auto", ["gh", "stack", "submit"]],
    ["gh stack link a b", ["gh", "stack", "link"]],
    ["(gh pr create)", ["gh", "pr", "create"]],
    ["pnpm test || gh pr create --draft", ["gh", "pr", "create"]],
    ["echo done | gh pr create --body-file -", ["gh", "pr", "create"]],
    ['gh pr create --body "a; b"', ["gh", "pr", "create"]],
    ["echo hi\ngh pr create", ["gh", "pr", "create"]],
    ["gh pr create --body-file - <<'EOF'\ntext\nEOF", ["gh", "pr", "create"]],
    ["cat <<EOF\ntext\nEOF\ngh pr create", ["gh", "pr", "create"]],
    ["/opt/homebrew/bin/gh pr create --draft", ["gh", "pr", "create"]],
    ["cat <<< hi\ngh pr create", ["gh", "pr", "create"]],
    ["cat <<<x && gh stack submit", ["gh", "stack", "submit"]],
  ])("finds the raise in %j", (command, words) => {
    expect(findPrRaise(command)).toEqual(words);
  });

  it.each([
    "gh pr view 1",
    "gh stack view",
    "git push",
    "gh",
    "FOO=1",
    "",
    "echo gh pr create",
    'echo "gh pr create"',
    "echo 'x; gh pr create'",
    "cat <<EOF\ngh pr create\nEOF",
    "cat <<-'EOF'\n\tgh stack submit\n\tEOF\nls",
    "gh pr create-comment",
    "ghx pr create",
    "gh pr create --help",
    "gh pr create -h",
    "gh stack submit --help",
    "gh stack link --help",
    "gh stack view",
    "/opt/homebrew/bin/gh pr create --help",
  ])("finds no raise in %j", (command) => {
    expect(findPrRaise(command)).toBeUndefined();
  });
});

describe("decide", () => {
  const files: Scope = { kind: "files", files: ["src/a.ts"] };
  const full: Scope = { kind: "full", reason: "config changed" };
  const base: DecideInput = {
    command: "gh pr create --draft",
    scope: files,
    record: { base: "origin/main", patchId: "abc" },
    currentId: "abc",
    targetBranch: "main",
    baseRef: "origin/main",
  };

  it("allows a command that raises no PR", () => {
    expect(decide({ ...base, command: "git push", record: undefined })).toEqual({ allow: true });
  });

  it("allows a raise with no source changes and no record", () => {
    expect(decide({ ...base, scope: { kind: "skip" }, record: undefined })).toEqual({
      allow: true,
    });
  });

  it("allows a full scope when the record matches the current changes", () => {
    expect(decide({ ...base, scope: full })).toEqual({ allow: true });
  });

  it("allows a files scope when the record matches the current changes", () => {
    expect(decide(base)).toEqual({ allow: true });
  });

  it.each([
    ["a stale record", files, { base: "origin/main", patchId: "old" }],
    ["a missing record", files, undefined],
    ["a full scope and a missing record", full, undefined],
  ])("denies %s", (_name, scope, record) => {
    const verdict = decide({ ...base, scope, record });

    expect(verdict.allow).toBe(false);
    expect(denyReason(verdict)).toContain("`pnpm stryker:changed --base origin/main`");
  });

  it("allows a record whatever base it names, because equal patch-ids mean an equal diff", () => {
    expect(
      decide({
        ...base,
        record: { base: "origin/lower", patchId: "abc" },
        targetBranch: "main",
        baseRef: "origin/main",
      }),
    ).toEqual({ allow: true });
  });

  it("suggests the ref that was resolved, which is local when the branch is not pushed", () => {
    const verdict = decide({
      ...base,
      record: undefined,
      targetBranch: "parent",
      baseRef: "parent",
    });

    expect(denyReason(verdict)).toContain("`pnpm stryker:changed --base parent`");
  });

  it("names the blocked raise in the reason", () => {
    const verdict = decide({
      ...base,
      command: "gh stack submit --auto",
      record: undefined,
    });

    expect(denyReason(verdict)).toContain("`gh stack submit`");
  });
});

function noParent(): undefined {
  return undefined;
}

describe("targetBranchOf", () => {
  it.each([
    [["gh", "pr", "create", "--draft"], "main"],
    [["gh", "pr", "create", "--base", "parent"], "parent"],
    [["gh", "pr", "create", "--base=parent", "--draft"], "parent"],
    [["gh", "pr", "create", "-B", "parent"], "parent"],
    [["gh", "pr", "create", "-Bparent"], "parent"],
    [["gh", "pr", "create", "--base"], "main"],
    [["gh", "pr", "create", "--base="], "main"],
    [["gh", "pr", "create", "--base", "p", "--base", "q"], "q"],
    [["gh", "pr", "create", "-B", "p", "--base=q"], "q"],
    [["gh", "pr", "create", "--base", "p", "--base="], "main"],
    [["gh", "pr", "create", "-dB", "parent"], "parent"],
  ])("reads the base of %j as %s", (words, expected) => {
    expect(targetBranchOf(words, noParent)).toBe(expected);
  });

  it("uses the stack's parent for gh stack submit, and main when it is unknown", () => {
    const submit = ["gh", "stack", "submit", "--auto"];

    expect(targetBranchOf(submit, () => "parent")).toBe("parent");
    expect(targetBranchOf(submit, noParent)).toBe("main");
  });

  it("ignores --base on gh stack submit, which takes its base from the stack", () => {
    expect(targetBranchOf(["gh", "stack", "submit", "--base", "x"], () => "parent")).toBe("parent");
  });
});

describe("parseHookInput", () => {
  it("reads the command and directory, ignoring other keys", () => {
    const text = JSON.stringify({
      tool_input: { command: "ls", timeout: 5 },
      cwd: "/repo",
      x: 1,
    });

    expect(parseHookInput(text)).toEqual({ command: "ls", cwd: "/repo" });
  });

  it("reports no command when the tool input has none", () => {
    const text = JSON.stringify({ tool_input: {}, cwd: "/repo" });

    expect(parseHookInput(text)).toEqual({ command: undefined, cwd: "/repo" });
  });

  it.each(["", "not json", "{}", JSON.stringify({ tool_input: { command: 1 }, cwd: "/r" })])(
    "throws on %j",
    (text) => {
      expect(() => parseHookInput(text)).toThrow(/./);
    },
  );
});

const denyShape = z.object({
  hookSpecificOutput: z.object({
    hookEventName: z.string(),
    permissionDecision: z.string(),
    permissionDecisionReason: z.string(),
  }),
});

describe("hookOutput", () => {
  it("prints nothing for an allow", () => {
    expect(hookOutput({ allow: true })).toBeUndefined();
  });

  it("prints a PreToolUse deny with the reason", () => {
    const deny: Verdict = { allow: false, reason: "Blocked." };

    expect(denyShape.parse(JSON.parse(hookOutput(deny) ?? ""))).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: "Blocked.",
      },
    });
  });
});

function denyReason(verdict: Verdict): string {
  return verdict.allow ? "" : verdict.reason;
}

describe("evaluateStdin on a real repo", () => {
  const repos: TestRepo[] = [];

  afterEach(() => {
    for (const repo of repos.splice(0)) {
      repo.remove();
    }
  });

  function branchRepo(): TestRepo {
    const repo = createTestRepo();
    repos.push(repo);
    repo.git("update-ref", "refs/remotes/origin/main", repo.base);
    return repo;
  }

  it("allows a source change with a matching record", () => {
    const repo = branchRepo();
    commitSourceChange(repo);
    recordPass(repo);

    expect(raise(repo)).toEqual({ allow: true });
  });

  it("denies a source change with no record", () => {
    const repo = branchRepo();
    commitSourceChange(repo);

    expect(raise(repo).allow).toBe(false);
  });

  it("denies once another commit makes the record old", () => {
    const repo = branchRepo();
    commitSourceChange(repo);
    recordPass(repo);
    repo.write("src/shared/b.ts", "export const b = 1;\n");
    repo.commit("add b");

    expect(raise(repo).allow).toBe(false);
  });

  it("keeps an allow when an in-scope file is untracked", () => {
    const repo = branchRepo();
    commitSourceChange(repo);
    recordPass(repo);
    repo.write("src/shared/untracked.ts", "export const u = 1;\n");

    expect(raise(repo)).toEqual({ allow: true });
  });

  function stackedBranch(): { repo: TestRepo; parentTip: string } {
    const repo = branchRepo();
    repo.git("checkout", "-q", "-b", "parent");
    repo.write("stryker.config.json", JSON.stringify({ mutate: ["src/shared/**/*.ts"] }));
    repo.commit("parent changes the Stryker config");
    const parentTip = repo.git("rev-parse", "HEAD").trim();
    repo.git("update-ref", "refs/remotes/origin/parent", parentTip);
    repo.git("checkout", "-q", "-b", "child");
    commitSourceChange(repo);

    return { repo, parentTip };
  }

  describe("on a stacked branch", () => {
    it("allows a record made against the PR's base", () => {
      const { repo, parentTip } = stackedBranch();
      writePassRecord(repo.dir, { base: "origin/parent", patchId: patchId(repo.dir, parentTip) });

      expect(raiseAgainst(repo, "gh pr create --draft --base parent")).toEqual({ allow: true });
    });

    it("denies a record made against main when the PR targets the parent", () => {
      const { repo } = stackedBranch();
      recordPass(repo);

      const verdict = raiseAgainst(repo, "gh pr create --draft --base parent");

      expect(verdict.allow).toBe(false);
      expect(denyReason(verdict)).toContain("against parent");
    });

    it("allows main as the target once the lower branch is merged and deleted, with the diff unchanged", () => {
      const { repo, parentTip } = stackedBranch();
      writeStackFile(repo, true);
      writePassRecord(repo.dir, { base: "origin/parent", patchId: patchId(repo.dir, parentTip) });
      repo.git("checkout", "-q", "main");
      repo.git("merge", "-q", "--no-ff", "-m", "merge parent", "parent");
      repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
      repo.git("branch", "-q", "-D", "parent");
      repo.git("update-ref", "-d", "refs/remotes/origin/parent");
      repo.git("checkout", "-q", "child");

      expect(raiseAgainst(repo, "gh stack submit --auto")).toEqual({ allow: true });
    });

    it("denies a record made against the parent when the PR targets main", () => {
      const { repo, parentTip } = stackedBranch();
      writePassRecord(repo.dir, { base: "origin/parent", patchId: patchId(repo.dir, parentTip) });

      expect(raiseAgainst(repo, "gh pr create --draft").allow).toBe(false);
    });

    it("reads the base of gh stack submit from the stack file when the branch below has a PR", () => {
      const { repo, parentTip } = stackedBranch();
      writeStackFile(repo, true);
      writePassRecord(repo.dir, { base: "origin/parent", patchId: patchId(repo.dir, parentTip) });

      expect(raiseAgainst(repo, "gh stack submit --auto")).toEqual({ allow: true });
    });

    it("checks against main when gh stack submit would raise a branch below that has no PR", () => {
      const { repo, parentTip } = stackedBranch();
      writeStackFile(repo, false);
      writePassRecord(repo.dir, { base: "origin/parent", patchId: patchId(repo.dir, parentTip) });

      expect(raiseAgainst(repo, "gh stack submit --auto").allow).toBe(false);
    });

    it("denies gh stack submit when a branch above has no PR, because submit would raise it unchecked", () => {
      const { repo, parentTip } = stackedBranch();
      repo.git("branch", "top");
      writeStackFile(repo, true, [{ branch: "top" }]);
      writePassRecord(repo.dir, { base: "origin/parent", patchId: patchId(repo.dir, parentTip) });

      const verdict = raiseAgainst(repo, "gh stack submit --auto");

      expect(verdict.allow).toBe(false);
      expect(denyReason(verdict)).toContain("top");
      expect(denyReason(verdict)).toContain("from the top branch");
    });

    it("ignores a branch above that is gone", () => {
      const { repo, parentTip } = stackedBranch();
      writeStackFile(repo, true, [{ branch: "gone" }]);
      writePassRecord(repo.dir, { base: "origin/parent", patchId: patchId(repo.dir, parentTip) });

      expect(raiseAgainst(repo, "gh stack submit --auto")).toEqual({ allow: true });
    });

    it("denies gh stack link outright, even from a branch that only changes docs", () => {
      const repo = branchRepo();
      repo.write("docs/notes.md", "notes\n");
      repo.commit("docs");

      const verdict = raiseAgainst(repo, "gh stack link a b");

      expect(verdict.allow).toBe(false);
      expect(denyReason(verdict)).toContain("`gh stack submit`");
      expect(denyReason(verdict)).toContain("`gh pr create --base <parent>`");
    });

    it.each([
      "gh pr create --head other",
      "gh pr create --head=other",
      "gh pr create -H other",
      "gh pr create -Hother",
      "gh pr create --head owner:other --draft",
      "gh pr create --head child --head other",
    ])("denies %s, because the check covers only the current branch", (command) => {
      const { repo, parentTip } = stackedBranch();
      writePassRecord(repo.dir, { base: "origin/parent", patchId: patchId(repo.dir, parentTip) });

      const verdict = raiseAgainst(repo, command);

      expect(verdict.allow).toBe(false);
      expect(denyReason(verdict)).toContain("other");
      expect(denyReason(verdict)).toContain("from that branch");
    });

    it.each(["--head child", "--head=child", "-H child", "--head owner:child"])(
      "treats gh pr create %s as a raise of the current branch",
      (head) => {
        const { repo, parentTip } = stackedBranch();
        writePassRecord(repo.dir, { base: "origin/parent", patchId: patchId(repo.dir, parentTip) });

        expect(raiseAgainst(repo, `gh pr create --base parent ${head}`)).toEqual({ allow: true });
        expect(raiseAgainst(repo, `gh pr create ${head}`).allow).toBe(false);
      },
    );

    it("names one branch above with has, and several with have", () => {
      const { repo } = stackedBranch();
      repo.git("branch", "top");
      repo.git("branch", "tip");
      writeStackFile(repo, true, [{ branch: "top" }]);
      const one = denyReason(raiseAgainst(repo, "gh stack submit --auto"));
      writeStackFile(repo, true, [{ branch: "top" }, { branch: "tip" }]);
      const two = denyReason(raiseAgainst(repo, "gh stack submit --auto"));

      expect(one).toContain("top, which has no PR");
      expect(two).toContain("top, tip, which have no PR");
    });

    it("denies gh stack submit when the branch is in two stacks, because the branches above are unknown", () => {
      const { repo } = stackedBranch();
      repo.write(
        ".git/gh-stack",
        JSON.stringify({
          stacks: [
            { trunk: { branch: "main" }, branches: [{ branch: "child" }] },
            { trunk: { branch: "main" }, branches: [{ branch: "child" }] },
          ],
        }),
      );

      const verdict = raiseAgainst(repo, "gh stack submit --auto");

      expect(verdict.allow).toBe(false);
      expect(denyReason(verdict)).toContain("more than one stack");
    });

    it("treats a null pull request above as no PR", () => {
      const { repo } = stackedBranch();
      repo.git("branch", "top");
      writeStackFile(repo, true, [{ branch: "top", pullRequest: null }]);

      expect(raiseAgainst(repo, "gh stack submit --auto").allow).toBe(false);
    });

    it("lets gh stack submit through when the branches above have PRs", () => {
      const { repo, parentTip } = stackedBranch();
      repo.git("branch", "top");
      writeStackFile(repo, true, [
        {
          branch: "top",
          pullRequest: { number: 3, id: "PR_y", url: "https://github.com/o/r/pull/3" },
        },
      ]);
      writePassRecord(repo.dir, { base: "origin/parent", patchId: patchId(repo.dir, parentTip) });

      expect(raiseAgainst(repo, "gh stack submit --auto")).toEqual({ allow: true });
    });

    it("targets main when the branch below was merged into origin/main", () => {
      const { repo } = stackedBranch();
      writeStackFile(repo, true);
      repo.git("update-ref", "refs/remotes/origin/main", repo.git("rev-parse", "parent").trim());
      recordPass(repo);

      const verdict = raiseAgainst(repo, "gh stack submit --auto");

      expect(verdict.allow).toBe(false);
      expect(denyReason(verdict)).toContain("against main");
    });

    it("targets main once the branch below was squash-merged and this one rebased onto it", () => {
      const { repo } = stackedBranch();
      writeStackFile(repo, true);
      repo.git("checkout", "-q", "main");
      repo.git("merge", "-q", "--squash", "parent");
      repo.git("commit", "-q", "-m", "squash parent");
      repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
      repo.git("rebase", "-q", "--onto", "origin/main", "parent", "child");
      writePassRecord(repo.dir, { base: "origin/main", patchId: patchId(repo.dir, "origin/main") });

      expect(() => raiseAgainst(repo, "gh stack submit --auto")).toThrow("gh stack rebase");

      writeStackFile(repo, true, [], { merged: true });

      expect(raiseAgainst(repo, "gh stack submit --auto")).toEqual({ allow: true });
    });

    it("falls back to main for gh stack submit when no stack file names the branch", () => {
      const { repo, parentTip } = stackedBranch();
      writePassRecord(repo.dir, { base: "origin/parent", patchId: patchId(repo.dir, parentTip) });

      expect(raiseAgainst(repo, "gh stack submit --auto").allow).toBe(false);
    });

    it("fails when the base is not an ancestor of the branch", () => {
      const { repo } = stackedBranch();
      repo.git("checkout", "-q", "parent");
      repo.write("src/shared/p.ts", "export const p = 1;\n");
      repo.commit("parent moves on");
      repo.git("update-ref", "refs/remotes/origin/parent", "HEAD");
      repo.git("checkout", "-q", "child");

      expect(() => raiseAgainst(repo, "gh pr create --base parent")).toThrow("not an ancestor");
    });
  });

  it("allows a docs-only branch with no record", () => {
    const repo = branchRepo();
    repo.write("docs/notes.md", "notes\n");
    repo.commit("docs");

    expect(raise(repo)).toEqual({ allow: true });
  });
});

function writeStackFile(
  repo: TestRepo,
  parentHasPullRequest: boolean,
  above: Array<{ branch: string; pullRequest?: unknown }> = [],
  parentMerge: { merged?: true } = {},
): void {
  const parent = parentHasPullRequest
    ? {
        branch: "parent",
        pullRequest: {
          number: 1,
          id: "PR_x",
          url: "https://github.com/o/r/pull/1",
          ...parentMerge,
        },
      }
    : { branch: "parent" };
  repo.write(
    ".git/gh-stack",
    JSON.stringify({
      stacks: [{ trunk: { branch: "main" }, branches: [parent, { branch: "child" }, ...above] }],
    }),
  );
}

function raiseAgainst(repo: TestRepo, command: string): Verdict {
  return evaluateStdin(JSON.stringify({ tool_input: { command }, cwd: repo.dir }));
}

function raise(repo: TestRepo): Verdict {
  return evaluateStdin(
    JSON.stringify({ tool_input: { command: "gh pr create --draft" }, cwd: repo.dir }),
  );
}

function recordPass(repo: TestRepo): void {
  writePassRecord(repo.dir, { base: "origin/main", patchId: patchId(repo.dir, repo.base) });
}

function commitSourceChange(repo: TestRepo): void {
  repo.write("src/shared/a.ts", "export const a = 2;\n");
  repo.commit("change a");
}
